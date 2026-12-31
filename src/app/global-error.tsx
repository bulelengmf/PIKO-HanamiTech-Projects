"use client";
import styles from "./global-error.module.css";

export default function GlobalError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <html lang="id">
      <body className={styles.body}>
        <main className={styles.panel} role="alert">
          <p className={styles.eyebrow}>Terjadi kendala</p>
          <h1 className={styles.title}>Piko belum dapat dimuat</h1>
          <p className={styles.message}>Coba muat ulang halaman. Jika masalah berlanjut, hubungi Management.</p>
          <button className={styles.button} onClick={retry}>Coba lagi</button>
        </main>
      </body>
    </html>
  );
}
