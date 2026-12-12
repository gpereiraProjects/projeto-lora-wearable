export function BrandMark({ size = 40 }) {
  return (
    <img
      className="guardian-brand-mark"
      src={import.meta.env.BASE_URL + "loraguardian.png"}
      width={size}
      height={size}
      alt=""
    />
  );
}
