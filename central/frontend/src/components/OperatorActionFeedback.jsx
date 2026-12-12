export function OperatorActionFeedback({ status }) {
  if (!status) return null;
  return <small className="operator-action-feedback" data-error={status.error || undefined}
    role={status.error ? "alert" : "status"}>{status.message}</small>;
}
