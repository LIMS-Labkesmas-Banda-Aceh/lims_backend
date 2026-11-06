const fs = require("node:fs");
const path = require("node:path");

const RESULTS_DIR = path.join(__dirname, "..", "..", "public", "results");

// Batas umur file dalam milidetik (misal: 30 hari)
const MAX_AGE_DAYS = parseInt(process.env.PDF_MAX_AGE_DAYS || "30", 10);
const MAX_AGE_MS = MAX_AGE_DAYS * 24 * 60 * 60 * 1000;

/**
 * Fungsi untuk menghapus PDF lama yang melebihi batas usia
 */
function cleanOldPdfs() {
  console.log(
    `✅ [Cleanup] Memulai pembersihan PDF LHU lama di folder results (Batas: ${MAX_AGE_DAYS} hari)...`,
  );

  if (!fs.existsSync(RESULTS_DIR)) return;

  fs.readdir(RESULTS_DIR, (err, files) => {
    if (err) {
      console.error("[Cleanup] Gagal membaca folder results:", err.message);
      return;
    }

    const now = Date.now();
    let deletedCount = 0;

    files.forEach((file) => {
      // Hanya proses file ber-ekstensi .pdf
      if (path.extname(file).toLowerCase() === ".pdf") {
        const filePath = path.join(RESULTS_DIR, file);

        fs.stat(filePath, (statErr, stats) => {
          if (statErr) return;

          // Cek waktu modifikasi file (mtimeMs)
          const fileAge = now - stats.mtimeMs;
          if (fileAge > MAX_AGE_MS) {
            fs.unlink(filePath, (unlinkErr) => {
              if (unlinkErr) {
                console.error(
                  `Gagal menghapus file ${file}:`,
                  unlinkErr.message,
                );
              } else {
                console.log(`[Cleanup] Menghapus PDF kadaluarsa: ${file}`);
              }
            });
            deletedCount++;
          }
        });
      }
    });
  });
}

/**
 * Jalankan penjadwalan pembersihan otomatis (misal: Setiap 24 jam sekali)
 */
function startAutomatedPdfCleanup() {
  // Jalankan sekali saat server baru dinyalakan
  cleanOldPdfs();

  // Set interval jalan setiap 24 jam (86.400.000 ms)
  const INTERVAL_24_HOURS = 24 * 60 * 60 * 1000;
  setInterval(cleanOldPdfs, INTERVAL_24_HOURS);
}

module.exports = { cleanOldPdfs, startAutomatedPdfCleanup };
