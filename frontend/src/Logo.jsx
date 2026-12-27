import { BRAND } from "./brand";

export default function Logo({ size = 32, showName = true, className = "" }) {
  return (
    <span className={`inline-flex items-center gap-2 font-extrabold tracking-tight ${className}`}>
      <img src="/favicon.svg" alt={showName ? "" : BRAND.name} width={size} height={size} />
      {showName && <span>{BRAND.name}</span>}
    </span>
  );
}
