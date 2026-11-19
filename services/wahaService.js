const fs = require("node:fs");
const path = require("node:path");
const prisma = require("../config/prisma");

const WAHA_URL = process.env.WAHA_URL || "https://wa.labkesmas-aceh.go.id";
const WAHA_API_KEY = process.env.WAHA_API_KEY;

// Helper untuk mendapatkan session aktif dari DB (system_settings) atau ENV
async function getActiveWahaSession(customSession = null) {
  if (customSession) return customSession;
  try {
    const setting = await prisma.system_settings.findUnique({
      where: { setting_key: "waha_session" },
    });
    if (setting && setting.setting_value) return setting.setting_value;
  } catch (err) {
    console.warn("Gagal mengambil waha_session dari DB, fallback ke env.");
  }
  return process.env.WAHA_SESSION || "LIMS_BLKM_BandaAceh";
}

function formatToWahaJid(phone) {
  if (!phone) return null;
  let cleaned = phone.toString().replace(/\D/g, "");
  if (cleaned.length < 10 || cleaned.length > 15) return null;

  if (cleaned.startsWith("0")) {
    cleaned = "62" + cleaned.slice(1);
  } else if (cleaned.startsWith("8")) {
    cleaned = "62" + cleaned;
  }
  return `${cleaned}@c.us`;
}

function cleanText(val) {
  if (!val) return "-";
  let str = String(val).trim();
  str = str.replace(/^["']|["']$/g, "");
  return str === "" ? "-" : str;
}

/**
 * Kirim Pesan Teks Notifikasi Pendaftaran Pasien
 */
async function sendRegistrationNotification(data, customSession = null) {
  try {
    const sessionToUse = await getActiveWahaSession(customSession);
    if (sessionToUse === "disabled") {
      console.log(" Registrasi dilewati (Status: Nonaktif).");
      return null;
    }
    const chatId = formatToWahaJid(data.no_kontak || data.no_telepon);
    if (!chatId) {
      console.warn("Nomor HP tidak valid:", data.no_kontak);
      return null;
    }

    const nama = cleanText(data.nama_pasien || data.nama_pelanggan || "Pasien");
    const noReg = cleanText(data.no_reg);
    const nik = cleanText(data.nik);

    const message =
      `Assalamu’alaikum warahmatullahi wabarakatuh,\n\n` +
      `Yth. Bapak/Ibu *${nama}*\n\n` +
      `Terima kasih telah melakukan pendaftaran pemeriksaan laboratorium di Balai Laboratorium Kesehatan Masyarakat Banda Aceh. Kepercayaan Anda merupakan prioritas bagi kami.\n\n` +
      `Berikut adalah rincian data pendaftaran Anda:\n` +
      `- No. Registrasi: *${noReg}*\n` +
      `- NIK: *${nik}*\n\n` +
      `Cara Cek Status & Unduh Hasil Lab (LHU): Anda dapat memantau progres pemeriksaan secara berkala serta mengunduh Laporan Hasil Uji (LHU) melalui tautan berikut: 👉 https://lims.labkesmas-aceh.go.id/cek-status\n\n` +
      `Petunjuk: Masukkan NIK dan No. Registrasi di atas pada halaman pelacakan yang tersedia.\n\n` +
      `Jika terdapat hal yang ingin dikonfirmasi, silakan menghubungi petugas kami.\n\n` +
      `Salam sehat selalu.\n` +
      `Wassalamu’alaikum warahmatullahi wabarakatuh,\n\n` +
      `Hormat kami,\n` +
      `*Balai Laboratorium Kesehatan Masyarakat Banda Aceh*`;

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
        session: sessionToUse,
      }),
    });

    const responseData = await res.json();
    if (!res.ok) {
      console.error(` Gagal WA Reg (${sessionToUse}):`, responseData);
      return null;
    }
    console.log(` WA Reg terkirim via session [${sessionToUse}]`);
    return responseData;
  } catch (error) {
    console.error("💥 Error WAHA Registrasi Exception:", error.message);
    return null;
  }
}

/**
 * Kirim File PDF LHU
 */
async function sendLhuPdfNotification(
  data,
  pdfPublicUrl,
  filename,
  customSession = null,
) {
  try {
    const sessionToUse = await getActiveWahaSession(customSession);
    if (sessionToUse === "disabled") {
      console.log("Pengiriman LHU PDF dilewati (Status: Nonaktif).");
      return null;
    }
    const chatId = formatToWahaJid(data.no_kontak || data.no_telepon);
    if (!chatId) return null;

    const nama = cleanText(data.nama_pasien || data.nama_pelanggan || "Pasien");
    const noReg = cleanText(data.no_reg);
    const nik = cleanText(data.nik);

    const caption =
      `Assalamu’alaikum warahmatullahi wabarakatuh,\n\n` +
      `Yth. Bapak/Ibu *${nama}*,\n` +
      `Hasil pemeriksaan laboratorium Anda di Balai Laboratorium Kesehatan Masyarakat Banda Aceh telah selesai dan resmi diterbitkan.\n\n` +
      `Berikut adalah rincian data pemeriksaan Anda:\n` +
      `- No. Registrasi: *${noReg}*\n` +
      `- NIK: *${nik}*\n\n` +
      `Dokumen LHU (PDF) terlampir pada pesan ini. Anda juga dapat mengunduhnya mandiri melalui:\n` +
      `🔗 https://lims.labkesmas-aceh.go.id/cek-status\n\n` +
      `Untuk membantu kami meningkatkan kualitas layanan, mohon kesediaannya mengisi survey kepuasan melalui tautan berikut:\n` +
      `📋 https://s.kemkes.go.id/surveykepuasanblkmaceh\n\n` +
      `Terima kasih atas kepercayaan Anda. Salam sehat selalu.\n\n` +
      `Wassalamu’alaikum warahmatullahi wabarakatuh,\n\n` +
      `Hormat kami,\n` +
      `*Balai Laboratorium Kesehatan Masyarakat Banda Aceh*`;

    // ----------------------------------------------------------------------
    // MENYIAPKAN PAYLOAD PDF LHU (LENGKAP DENGAN MIMETYPE)
    // ----------------------------------------------------------------------
    const finalFilename = filename || `LHU_${noReg}.pdf`;

    let filePayload = {
      url: pdfPublicUrl,
      filename: finalFilename,
      mimetype: "application/pdf", // 🔥 KUNCI UTAMA: Agar WAHA tidak mengirimnya sebagai .bin
    };

    // Pengecekan file lokal (Fallback Base64 untuk mode testing)
    const possiblePaths = [
      path.join(process.cwd(), "public", "results", finalFilename),
      path.join(__dirname, "..", "..", "public", "results", finalFilename),
      path.join(__dirname, "..", "public", "results", finalFilename),
    ];

    let pdfLocalPath = "";
    for (const p of possiblePaths) {
      if (fs.existsSync(p)) {
        pdfLocalPath = p;
        break;
      }
    }

    const isRealProductionServer =
      process.env.NODE_ENV === "production" &&
      process.env.IS_SERVER_KANTOR === "true";

    if (pdfLocalPath && !isRealProductionServer) {
      console.log(`[WAHA - ${sessionToUse}] Sending PDF via Base64 Payload...`);
      const pdfBuffer = fs.readFileSync(pdfLocalPath);
      filePayload = {
        mimetype: "application/pdf",
        filename: finalFilename,
        data: pdfBuffer.toString("base64"),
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
        session: sessionToUse,
      }),
    });

    const responseData = await res.json();
    if (!res.ok) {
      console.error(`Gagal kirim WA PDF LHU (${sessionToUse}):`, responseData);
      return null;
    }
    console.log(`WA PDF LHU terkirim via session [${sessionToUse}]`);
    return responseData;
  } catch (error) {
    console.error("Error Fetch WAHA File:", error.message);
    return null;
  }
}

module.exports = {
  formatToWahaJid,
  sendRegistrationNotification,
  sendLhuPdfNotification,
};
