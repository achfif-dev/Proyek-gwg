import { memo, Suspense, useRef } from "react";

// Tab yang tersembunyi tidak ikut render ulang; begitu aktif lagi ia langsung memakai props terbaru.
const Beku = memo(({ children }) => children, (_, baru) => !baru.aktif);

// Tab baru dipasang saat pertama kali dibuka, lalu tetap hidup (filter & isian tidak hilang).
export function PanelTab({ aktif, fallback, children }) {
  const pernahAktif = useRef(false);
  if (aktif) pernahAktif.current = true;
  if (!pernahAktif.current) return null;
  return (
    <div style={{ display: aktif ? "block" : "none" }}>
      <Suspense fallback={fallback}>
        <Beku aktif={aktif}>{children}</Beku>
      </Suspense>
    </div>
  );
}
