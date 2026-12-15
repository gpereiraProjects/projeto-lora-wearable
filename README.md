<p align="center">
  <img src="central/frontend/public/loraguardian.png" alt="LoRa Guardian logo" width="160">
</p>

<h1 align="center">LoRa Guardian</h1>

<p align="center">
  An end-to-end IoT prototype for monitoring lone workers, detecting potential falls on-device, and coordinating operator response over LoRaWAN.
  A web dashboard combines incident handling with supervised drone control, live video, and weather-based flight advice.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/ESP32-E7352C?style=flat-square&amp;logo=espressif&amp;logoColor=white" alt="ESP32">
  <img src="https://img.shields.io/badge/FreeRTOS-0B798A?style=flat-square" alt="FreeRTOS">
  <img src="https://img.shields.io/badge/LoRaWAN-0067B9?style=flat-square" alt="LoRaWAN">
  <img src="https://img.shields.io/badge/C%2B%2B%20%2F%20TinyML-00599C?style=flat-square&amp;logo=cplusplus&amp;logoColor=white" alt="C++ / TinyML">
  <img src="https://img.shields.io/badge/Node.js-339933?style=flat-square&amp;logo=nodedotjs&amp;logoColor=white" alt="Node.js">
  <img src="https://img.shields.io/badge/React-20232A?style=flat-square&amp;logo=react&amp;logoColor=61DAFB" alt="React">
  <img src="https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&amp;logo=postgresql&amp;logoColor=white" alt="PostgreSQL">
</p>

## System architecture

```mermaid
flowchart TB
    subgraph wearable["1. Wearable"]
        W["ESP32 / FreeRTOS / TinyML"]
    end
    subgraph central["2. LoRaWAN, TTN and central web"]
        G["SenseCAP M2"] <-->|"LoRa Basics Station"| T["The Things Network"]
        T -->|"MQTT / TLS: FPort 3"| A["Node.js / Express API"]
        A -->|"HTTPS: RESET_NORMAL / FPort 4"| T
        A <-->|"REST / WebSocket"| U["React / Vite + weather advisory"]
        A <--> D["PostgreSQL or memory"]
    end
    subgraph aerial["3. Supervised aerial support"]
        R["DJI Tello / RoboMaster TT"] -->|"UDP H.264"| F["FFmpeg to MJPEG"]
    end
    W <-->|"LoRaWAN EU868"| G
    A -->|"Operator-supervised flight commands"| R
    F -->|"Live video via backend"| U
```

The wearable makes local alert decisions. The central backend ingests TTN events, persists state, and serves the dashboard; the browser receives updates from the backend rather than connecting directly to TTN.

Remote reset has an explicit lifecycle: the operator requests `RESET_NORMAL`, the backend queues the FPort 4 downlink, and the wearable returns a matching FPort 3 type-5 confirmation. **Queued by TTN is distinct from confirmed by the wearable.** Closing the dashboard incident is a separate operator action.

## Core subsystems

| Subsystem | Implementation and verified results |
| --- | --- |
| **Wearable hardware** | LILYGO LoRa32/T3 V1.3: ESP32, SX1276 at 868 MHz, SSD1306 OLED; ADXL335 with measured six-orientation calibration; DFRobot SEN0213 ECG module; NEO-M8N GPS; SOS button; **TMB12A05 active electromagnetic buzzer on GPIO 23**. |
| **Firmware and on-device ML** | Dual-core FreeRTOS architecture; active V2.1a Random Forest exported as static C++: **60 trees, 1,794 nodes, 18 orientation-independent features**. Two consecutive positive windows confirm a candidate; heuristic fallback handles unavailable, invalid, or stale ML results. Reported on-device inference is **~0.6 ms**. Python/C++ parity covered **7,627 windows with zero peak-index, decision, or confirmation divergences**. |
| **LoRaWAN and operations dashboard** | EU868 OTAA through SenseCAP M2 and TTN using LoRa Basics Station; **24-byte big-endian payload on FPort 3**, remote reset on FPort 4. Node.js/Express, PostgreSQL persistence, verified in-memory mode, and React/Vite. Global proximity matching associates work orders with wearables; ties require operator input. Offline actions reconcile with server state, and remote reset requires wearable confirmation. |
| **Supervised aerial support** | Dashboard flight control for DJI Tello / RoboMaster TT; **UDP H.264 → FFmpeg → MJPEG** live video; weather-conditions flight advisory. Physical flight commands are disabled by default and require explicit configuration and operator supervision. |

A suspected automatic event opens a **7 s cancellation window**: a continuous **2 s button hold must start within that window**. Manual SOS uses **three consecutive clicks**. NVS preserves active emergencies across reboots; the operator resets them remotely.

The ML input is a 200-sample window at 100 Hz, evaluated every 25 samples. Inference time is separate from acquisition, confirmation, and radio delivery latency. Numerical parity is not bit-for-bit floating-point equality or a measure of fall-detection accuracy. See the [validation record (PT)](docs/validation.md) and [V2.1a evaluation (PT)](firmware/ml/v2/RELATORIO_V21A.md).

## Repository structure

- [`firmware/`](firmware/)
  - [`wearable/`](firmware/wearable/) — main Arduino/ESP32 firmware, native tests, and scheduling diagram.
  - [`ml/`](firmware/ml/) — calibration, model tooling, and published evaluation artifacts.
  - [`tests/`](firmware/tests/) — isolated hardware and integrated radio test sketches.
- [`central/`](central/)
  - [`backend/`](central/backend/) — API, persistence, TTN integration, and supervised drone services.
  - [`frontend/`](central/frontend/) — React/Vite operator and technician interfaces.
- [`protocol/`](protocol/) — binary payload and remote reset contract.
- [`hardware/`](hardware/) — component list and wiring.
- [`docs/`](docs/) — architecture, requirements, gateway setup, and validation.
- [`prototipo/`](prototipo/) — enclosure CAD and mechanical drawings.
- [`apresentacao/`](apresentacao/) — project presentation and PDF.

## Quick start

### Backend in memory mode

Prerequisites: **Node.js 22.12+ and npm**. From the repository root:

```sh
cd central/backend
npm ci
node --env-file=.env.example --input-type=module -e "process.env.STORAGE='memory'; await import('./src/index.js')"
```

This uses the tracked [backend environment template](central/backend/.env.example) and selects `STORAGE=memory` through `storageConfig().memory`. Open [the health endpoint](http://127.0.0.1:3001/api/health); the expected response is:

```json
{"status":"ok","storage":"memory"}
```

Memory state is discarded when the process exits. For PostgreSQL, account setup, or real TTN data, follow the [backend guide (PT)](central/backend/README.md) and [TTN integration guide (PT)](central/backend/docs/integracao.md). Keep all private configuration outside version control.

### React/Vite frontend

In a second terminal, from the repository root:

```sh
cd central/frontend
npm ci
npm run dev
```

Open [the dashboard](http://127.0.0.1:5173/). Vite proxies HTTP and WebSocket traffic to the backend on port 3001. Its optional `API_PROXY_TARGET` setting is documented in the tracked [frontend environment template](central/frontend/.env.example). See the [dashboard and account workflows (PT)](central/frontend/README.md).

### ESP32 firmware

Install **Arduino-ESP32 3.3.12**, **RadioLib 8.0.0**, **TinyGPSPlus**, **Adafruit GFX**, and **Adafruit SSD1306**. Configure private LoRaWAN settings using the tracked [configuration template](firmware/wearable/src/headers/credentials.example.h) and the [firmware setup guide (PT)](firmware/wearable/README.md#compilar-e-selecionar-o-perfil).

With Arduino CLI available, compile from the repository root:

```sh
arduino-cli compile --fqbn esp32:esp32:esp32 firmware/wearable
```

Alternatively, open [`wearable.ino`](firmware/wearable/wearable.ino) in Arduino IDE and select **ESP32 Dev Module**. Preserve NVS between uploads. The current [firmware configuration](firmware/wearable/src/headers/config.h) selects `GUARDIAN_FALL_ML_MODE=2` and `GUARDIAN_FALL_ML_TRACE=0`. Follow the [wiring guide (PT)](hardware/wiring.md) before powering the hardware.

## Testing

Run these commands from the repository root after installing the npm dependencies above:

```sh
npm --prefix central/backend test
npm --prefix central/backend run check
npm --prefix central/frontend test
node firmware/wearable/js/test_formatter.js
```

For the Python tests, use a **Python 3.12** virtual environment:

```sh
python -m pip install -r firmware/ml/requirements.txt
python -B -m unittest discover -s firmware/ml/calibracao -p "test_*.py" -v
python -B -m unittest discover -s firmware/ml/v2 -p "test_*.py" -v
```

On Windows, run the native firmware suites in **PowerShell**, with `g++` on the path and TinyGPSPlus and RadioLib installed in the default Arduino sketchbook library directory:

```powershell
& ./firmware/wearable/tests/run_host_tests.ps1 -Compiler g++
```

The native suites exercise production firmware with simulated peripherals and the committed test fixtures. They do not replace ESP32 compilation or physical radio tests. Full model retraining and Python/C++ parity reruns require the private datasets; the [published parity results](firmware/ml/v2/resultado_v21_producao/paridade.json) remain available for inspection.

## Documentation

**The detailed technical documentation and presentation materials are in Portuguese (PT).** Source code and machine-readable artifacts are linked directly where useful.

| Topic | Reference |
| --- | --- |
| System design | [Architecture (PT)](docs/architecture.md) · [Requirements (PT)](docs/requirements.md) |
| Hardware | [Components (PT)](hardware/components.md) · [Wiring (PT)](hardware/wiring.md) |
| Firmware | [Wearable guide (PT)](firmware/wearable/README.md) · [Scheduling diagram (PT)](firmware/wearable/diagrams/escalonamento_wearable.html) |
| Radio and operations | [Protocol (PT)](protocol/README.md) · [Gateway setup (PT)](docs/gateway.md) · [Confirmed remote reset (PT)](central/backend/TTN_DOWNLINK.md) |
| ML and evidence | [ML pipeline (PT)](firmware/ml/README.md) · [V2.1a evaluation (PT)](firmware/ml/v2/RELATORIO_V21A.md) · [Validation record (PT)](docs/validation.md) |
| Aerial support | [Supervised drone runbook (PT)](central/RUNBOOK-DRONE.md) |
| Presentation | [Final presentation (PT)](apresentacao/LoRaGuardian_Apresentacao_Final.pptx) |

## Known limitations and academic context

This is an academic embedded-systems prototype integrating sensing, local inference, radio networking, and supervisory web software.

- **Battery autonomy remains unmeasured:** current consumption and continuous operating duration still need to be recorded.
- **ECG/BPM estimates are experimental and non-diagnostic.** The system has no clinical or safety certification.
- **Fall-detection generalization is limited.** Soft falls may not meet the 2 g peak guard, and the final model includes recordings previously used as an episodic holdout.
- **Raw fall-detection training datasets remain private and excluded from this public repository.** Published models, aggregate results, code, and public test fixtures support inspection; full retraining requires access to the private recordings.
- **Radio delivery depends on connectivity and airtime limits.** The measured inference time does not establish an end-to-end alert deadline.
- **Drone support is operator-supervised.** Weather advice supports the operator's judgment; it does not authorize or autonomously initiate a flight.
