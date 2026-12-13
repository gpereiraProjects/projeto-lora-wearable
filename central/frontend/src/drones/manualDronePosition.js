import { validMissionLocation } from "./telloControl.js";

// Local console state only: never write this position into hardware telemetry.
export const initialManualDronePosition = { position: null, selecting: false };

export function reduceManualDronePosition(state, action) {
  switch (action.type) {
    case "start":
      return action.gpsFresh ? state : { ...state, selecting: true };
    case "cancel":
      return { ...state, selecting: false };
    case "select":
      if (action.gpsFresh || !state.selecting || !validMissionLocation(action.position)) return state;
      return { position: { latitude: action.position.latitude, longitude: action.position.longitude }, selecting: false };
    case "clear":
    case "hardware-fix":
      return initialManualDronePosition;
    default:
      return state;
  }
}

export function manualDroneGpsView(hardwareGps, selection) {
  const fresh = Boolean(hardwareGps.fresh && validMissionLocation(hardwareGps.position));
  const manual = !fresh && validMissionLocation(selection.position);
  return {
    position: manual ? selection.position : validMissionLocation(hardwareGps.position) ? hardwareGps.position : null,
    fresh, manual,
    selecting: !fresh && selection.selecting,
  };
}
