const util = require("util");
const exec = util.promisify(require("child_process").exec);
const path = require("path");
const fs = require("fs");
const os = require("os");
const cron = require("node-cron");
require("dotenv").config();

const BACKUP_DIR = path.join(__dirname, "..", "..", "backups");

if (!fs.existsSync(BACKUP_DIR)) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

const backupDatabase = async () => {
  const date = new Date();
  const dateString = date.toISOString().replace(/:/g, "-").replace(/\..+/, "");
  const fileName = `lims_backup_${dateString}.sql`;
  const filePath = path.join(BACKUP_DIR, fileName);

  const dbUser = process.env.DB_USER || "root";
  const dbPassword = process.env.DB_PASSWORD || "";
  const dbName = process.env.DB_NAME || "lims_db";
  const dbHost = process.env.DB_HOST || "localhost";

  // Deteksi OS: Windows vs Linux/Docker
  const isWindows = os.platform() === "win32";
  const mysqldumpPath = isWindows
    ? '"C:\\xampp\\mysql\\bin\\mysqldump.exe"'
    : "mysqldump";

  // Dump Command dengan parameter aman (--single-transaction --quick agar tidak mengunci tabel InnoDB)
  let dumpCommand = `${mysqldumpPath} --single-transaction --quick -h ${dbHost} -u ${dbUser}`;
  if (dbPassword) {
    dumpCommand += ` -p"${dbPassword}"`;
  }
  dumpCommand += ` ${dbName} > "${filePath}"`;

  try {
    console.log(`[Backup] Mengekstrak database ${dbName} ke ${fileName}...`);

    // Eksekusi Dump Database
    await exec(dumpCommand);
    console.log(`✅ [Backup Success] Dump SQL berhasil dibuat secara lokal.`);

    // Eksekusi Rclone ke Cloud (Google Drive / S3)
    const rcloneRemote = process.env.RCLONE_REMOTE_NAME || "gdrive";
    const rcloneFolder = process.env.RCLONE_DEST_FOLDER || "Backup_LIMS";

    console.log(`[Rclone] Memulai upload ${fileName} ke cloud via Rclone...`);

    const rcloneCommand = `rclone copy "${filePath}" "${rcloneRemote}:${rcloneFolder}"`;
    await exec(rcloneCommand);
    console.log(
      `✅ [Rclone Success] File berhasil diamankan ke remote ${rcloneRemote}:${rcloneFolder}`,
    );

    // AUTO-CLEANUP LOKAL: Hapus file .sql lokal setelah berhasil ter-upload ke Cloud
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      console.log(`🗑️ [Cleanup] File backup lokal ${fileName} dibersihkan.`);
    }
  } catch (error) {
    // Sembunyikan isi command agar password DB tidak bocor ke log error
    console.error(
      `❌ [Backup/Rclone Error] Proses backup gagal:`,
      error.message,
    );

    // Hapus file parsial/rusak jika gagal mid-way
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  }
};

module.exports = {
  startAutomatedBackup: () => {
    // Berjalan setiap jam 18:00 WIB
    cron.schedule(
      "0 18 * * *",
      () => {
        console.log(
          "[Backup Cron] Memulai proses auto-backup & rclone sync...",
        );
        backupDatabase();
      },
      {
        scheduled: true,
        timezone: "Asia/Jakarta",
      },
    );

    console.log("✅ Auto-Backup Rclone aktif (Berjalan tiap 18:00 WIB).");
  },
  triggerManualBackup: backupDatabase,
};
