const fs = require("node:fs");
const path = require("node:path");

const WAHA_URL = process.env.WAHA_URL || "https://wa.labkesmas-aceh.go.id";
const WAHA_API_KEY = process.env.WAHA_API_KEY;
const WAHA_SESSION = process.env.WAHA_SESSION || "session_BLKM_BandaAceh";

function formatToWahaJid(phone) {
  if (!phone) return null;
  let cleaned = phone.toString().replace(/\D/g, "");
  if (cleaned.startsWith("0")) {
    cleaned = "62" + cleaned.slice(1);
  } else if (cleaned.startsWith("8")) {
    cleaned = "62" + cleaned;
  }
  return `${cleaned}@c.us`;
}

/**
 * Kirim Pesan Teks Notifikasi Pendaftaran Pasien
 */
async function sendRegistrationNotification(data) {
  try {
    const chatId = formatToWahaJid(data.no_kontak || data.no_telepon);
    if (!chatId) return null;

    const nama = data.nama_pasien || data.nama_pelanggan || "Pasien";
    const noReg = data.no_reg || "-";
    const nikInfo = data.nik ? `\nNIK: ${data.nik}` : "";

    const message =
      `Halo ${nama},\n\n` +
      `Terima kasih telah melakukan pendaftaran pemeriksaan laboratorium di Balai Labkesmas Banda Aceh.\n\n` +
      `Berikut data pendaftaran kamu:\n` +
      `No. Registrasi: ${noReg}` +
      `${nikInfo}\n\n` +
      `-------------------------------------\n` +
      `Cara Cek Status & Download Hasil Lab:\n` +
      `Kamu dapat memantau proses pemeriksaan dan mengunduh hasil (LHU) secara berkala melalui tautan berikut:\n` +
      `https://lims.labkesmas-aceh.go.id/cek-status\n\n` +
      `Petunjuk: Masukkan NIK dan No. Registrasi di atas pada halaman tracking.\n\n` +
      `Jika ada pertanyaan lebih lanjut, silakan hubungi petugas kami. Semoga sehat selalu.`;

    const res = await fetch(`${WAHA_URL}/api/sendText`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Api-Key": WAHA_API_KEY,
        api_key: WAHA_API_KEY,
        Authorization: `Bearer ${WAHA_API_KEY}`,
      },
      body: JSON.stringify({
        chatId,
        text: message,
        session: WAHA_SESSION,
      }),
    });

    return await res.json();
  } catch (error) {
    console.error("Error WAHA Registrasi:", error.message);
  }
}

/**
 * Kirim File PDF LHU (Hibrid: URL Link + Fallback Base64)
 */
async function sendLhuPdfNotification(data, pdfPublicUrl, filename) {
  try {
    const chatId = formatToWahaJid(data.no_kontak || data.no_telepon);
    if (!chatId) return null;

    const nama = data.nama_pasien || data.nama_pelanggan || "Pasien";
    const noReg = data.no_reg || "-";
    const nikInfo = data.nik ? `\nNIK: ${data.nik}` : "";

    const caption =
      `Halo ${nama},\n\n` +
      `Hasil pemeriksaan laboratorium kamu di Balai Labkesmas Banda Aceh telah selesai dan resmi diterbitkan.\n\n` +
      `Detail Pemeriksaan:\n` +
      `No. Registrasi: ${noReg}` +
      `${nikInfo}\n\n` +
      `Dokumen LHU (Laporan Hasil Uji) resmi telah dilampirkan bersama pesan ini dalam bentuk PDF.\n\n` +
      `Kamu juga dapat mengunduhnya kapan saja secara mandiri melalui tautan berikut:\n` +
      `https://lims.labkesmas-aceh.go.id/cek-status\n\n` +
      `Terima kasih atas kepercayaan kamu. Semoga sehat selalu.`;

    // ----------------------------------------------------------------------
    // CARI FILE LOKAL DENGAN BEBERAPA KEMUNGKINAN PATH
    // ----------------------------------------------------------------------
    let filePayload;
    const possiblePaths = [
      path.join(process.cwd(), "public", "results", filename),
      path.join(__dirname, "..", "..", "public", "results", filename),
      path.join(__dirname, "..", "public", "results", filename),
    ];

    let pdfLocalPath = "";
    for (const p of possiblePaths) {
      if (fs.existsSync(p)) {
        pdfLocalPath = p;
        break;
      }
    }

    // Pengecekan apakah benar-benar di server kantor (Production sesungguhnya)
    const isRealProductionServer =
      process.env.NODE_ENV === "production" &&
      process.env.IS_SERVER_KANTOR === "true";

    if (pdfLocalPath && !isRealProductionServer) {
      console.log(
        " [WAHA] Mode Testing/Lokal: Mengirim PDF via Base64 Payload...",
      );
      const pdfBuffer = fs.readFileSync(pdfLocalPath);
      filePayload = {
        mimetype: "application/pdf",
        filename: filename || `LHU_${noReg}.pdf`,
        data: pdfBuffer.toString("base64"),
      };
    } else {
      console.log(
        "[WAHA] Mode Production Server Kantor: Mengirim PDF via URL Link Gateway...",
        pdfPublicUrl,
      );
      filePayload = {
        url: pdfPublicUrl,
        filename: filename || `LHU_${noReg}.pdf`,
      };
    }

    const res = await fetch(`${WAHA_URL}/api/sendFile`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Api-Key": WAHA_API_KEY,
        api_key: WAHA_API_KEY,
        Authorization: `Bearer ${WAHA_API_KEY}`,
      },
      body: JSON.stringify({
        chatId,
        file: filePayload,
        caption,
        session: WAHA_SESSION,
      }),
    });

    const responseData = await res.json();
    if (!res.ok) {
      console.error("Gagal kirim WA PDF LHU:", responseData);
      return null;
    }
    console.log("✅ WA PDF LHU berhasil terkirim:", responseData);
    return responseData;
  } catch (error) {
    console.error("Error Fetch WAHA File:", error.message);
  }
}

module.exports = {
  formatToWahaJid,
  sendRegistrationNotification,
  sendLhuPdfNotification,
};
