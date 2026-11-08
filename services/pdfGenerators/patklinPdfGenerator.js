const puppeteer = require("puppeteer");
const path = require("node:path");
const fs = require("node:fs");
const QRCode = require("qrcode");
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const {
  getDisplayRefRange,
  smartAnalyzeResult,
} = require("../../utils/testAnalyzer");

const PUBLIC_RESULTS_DIR = path.join(
  __dirname,
  "..",
  "..",
  "public",
  "results",
);
if (!fs.existsSync(PUBLIC_RESULTS_DIR)) {
  fs.mkdirSync(PUBLIC_RESULTS_DIR, { recursive: true });
}

function formatDateIndo(dateStr) {
  if (!dateStr) return "-";
  const dateObj = new Date(dateStr);
  if (isNaN(dateObj.getTime())) return "-";
  return dateObj.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function formatTimeIndo(dateStr) {
  if (!dateStr) return "-";
  const dateObj = new Date(dateStr);
  if (isNaN(dateObj.getTime())) return "-";
  return dateObj.toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

// Helper untuk membersihkan tanda kutip berlebih dari string
function cleanText(val) {
  if (val === null || val === undefined) return "-";
  let str = String(val).trim();
  str = str.replace(/^["']|["']$/g, "");
  return str === "" ? "-" : str;
}

// Helper format Tanggal Lahir & Umur
function formatTglLahirDanUmur(tglLahirStr, umurVal) {
  if (!tglLahirStr && !umurVal) return "-";

  let formattedDate = "-";
  if (tglLahirStr) {
    const birthDate = new Date(tglLahirStr);
    if (!isNaN(birthDate.getTime())) {
      const day = String(birthDate.getDate()).padStart(2, "0");
      const month = String(birthDate.getMonth() + 1).padStart(2, "0");
      const year = birthDate.getFullYear();
      formattedDate = `${day} - ${month} - ${year}`;
    }
  }

  let umurText = "";
  if (umurVal !== undefined && umurVal !== null && umurVal !== "") {
    if (tglLahirStr) {
      const birthDate = new Date(tglLahirStr);
      const today = new Date();
      let months = today.getMonth() - birthDate.getMonth();
      let days = today.getDate() - birthDate.getDate();

      if (days < 0) {
        months -= 1;
        const prevMonth = new Date(today.getFullYear(), today.getMonth(), 0);
        days += prevMonth.getDate();
      }
      if (months < 0) {
        months += 12;
      }

      umurText = `${umurVal} Tahun ${months} Bulan ${days} Hari`;
    } else {
      umurText = `${umurVal} Tahun`;
    }
  } else if (tglLahirStr) {
    const birthDate = new Date(tglLahirStr);
    const today = new Date();
    let years = today.getFullYear() - birthDate.getFullYear();
    let months = today.getMonth() - birthDate.getMonth();
    let days = today.getDate() - birthDate.getDate();

    if (days < 0) {
      months -= 1;
      const prevMonth = new Date(today.getFullYear(), today.getMonth(), 0);
      days += prevMonth.getDate();
    }
    if (months < 0) {
      years -= 1;
      months += 12;
    }
    umurText = `${years} Tahun ${months} Bulan ${days} Hari`;
  }

  return `${formattedDate} / ${umurText}`;
}

// Fungsi render LHU Reference
function renderLhuReference(test, gender) {
  if (
    test.deskripsi_rujukan &&
    test.deskripsi_rujukan.trim() !== "" &&
    !test.deskripsi_rujukan.trim().startsWith("{") &&
    !test.deskripsi_rujukan.toLowerCase().includes("lihat parameter")
  ) {
    const text = test.deskripsi_rujukan.trim();

    if (text.includes("|")) {
      const itemsHtml = text
        .split("|")
        .map((item) => `<div>${cleanText(item)}</div>`)
        .join("");
      return `<div style="text-align: left; display: inline-block; font-size: 10.5px; line-height: 1.3;">${itemsHtml}</div>`;
    }

    const formattedText = text
      .replace(
        /(\s*)(Normal\s*:|Risiko\s*:|Tinggi\s*:|Borderline\s*:|Rendah\s*:)/gi,
        "\n$2",
      )
      .trim();

    return `<div style="text-align: left; display: inline-block; font-size: 10.5px; line-height: 1.3; white-space: pre-line;">${cleanText(
      formattedText,
    )}</div>`;
  }

  const displayRange = getDisplayRefRange(test, gender);
  return cleanText(displayRange);
}

async function generatePatklinPdf(data, tests = []) {
  try {
    // Ambil Setting LIMS dari DB system_settings
    let signatureMode = "qr";
    let kodeLaboratorium = "-";
    let useKopSurat = true;

    try {
      const allSettings = await prisma.system_settings.findMany();
      const settingsMap = {};
      allSettings.forEach((s) => {
        settingsMap[s.setting_key] = s.setting_value;
      });

      if (settingsMap.kode_laboratorium) {
        kodeLaboratorium = cleanText(settingsMap.kode_laboratorium);
      }
      if (settingsMap.signature_mode) {
        signatureMode = settingsMap.signature_mode;
      }
      if (settingsMap.use_kop_surat !== undefined) {
        useKopSurat = settingsMap.use_kop_surat === "true";
      }
    } catch (dbErr) {
      console.error("Gagal ambil settings DB untuk PDF:", dbErr.message);
    }

    const validatorName = cleanText(
      data.validator || "dr. Uzi Mardha Phoenna, Sp.PK",
    );
    const patientGender = data.jenis_kelamin || "L";

    // Generate QR Code jika mode QR aktif
    let qrCodeBase64 = "";
    if (signatureMode === "qr") {
      const qrValidationData = JSON.stringify({
        rs: "BLKM Banda Aceh",
        reg: data.no_reg,
        lab_id: data.no_sampel_lab,
        pasien: cleanText(data.nama_pasien),
        status: "VALIDATED",
        verifikator: cleanText(data.verifikator || "-"),
        validator: validatorName,
        date: data.validated_at || new Date().toISOString(),
      });
      qrCodeBase64 = await QRCode.toDataURL(qrValidationData, {
        width: 90,
        margin: 1,
      });
    }

    // Kategori Utama
    let masterCategoryName = "PEMERIKSAAN LABORATORIUM";
    if (tests && tests.length > 0 && tests[0].pemeriksaan_name) {
      masterCategoryName = cleanText(tests[0].pemeriksaan_name).toUpperCase();
    } else if (data.jenis_pemeriksaan) {
      masterCategoryName = cleanText(data.jenis_pemeriksaan)
        .replace(/\(\d+\)/g, "")
        .replace(/,/g, " & ")
        .trim()
        .toUpperCase();
    }

    // Cari Gambar Kop Surat di Folder Assets / Public Backend
    let kopImgBase64 = "";
    const possibleKopPaths = [
      path.join(process.cwd(), "public", "kop_mail.png"),
      path.join(__dirname, "..", "..", "assets", "kop_mail.png"),
      path.join(__dirname, "..", "..", "public", "kop_mail.png"),
    ];

    for (const kopPath of possibleKopPaths) {
      if (fs.existsSync(kopPath)) {
        const kopBuffer = fs.readFileSync(kopPath);
        kopImgBase64 = `data:image/png;base64,${kopBuffer.toString("base64")}`;
        break;
      }
    }

    // Template HTML LHU dengan Repeating Header untuk Multi-Page PDF
    const htmlContent = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8" />
      <style>
        @page {
          size: A4;
          margin: 12mm 12mm 12mm 12mm;
        }
        body {
          font-family: Arial, sans-serif;
          font-size: 11px;
          color: #000;
          margin: 0;
          padding: 0;
        }

        table.page-container {
          width: 100%;
          border-collapse: collapse;
        }
        thead.page-header {
          display: table-header-group;
        }
        tbody.page-body {
          display: table-row-group;
        }

        .header-kop { text-align: center; margin-bottom: 8px; width: 100%; }
        .header-kop img { width: 100%; height: auto; display: block; }
        .title { text-align: center; font-weight: bold; font-size: 13px; margin: 8px 0 10px 0; }
        
        .grid-info { display: flex; justify-content: space-between; gap: 20px; margin-bottom: 12px; }
        .info-table { width: 48%; border-collapse: collapse; }
        .info-table td { padding: 2px 0; vertical-align: top; font-size: 10.5px; }

        .table-result { width: 100%; border-collapse: collapse; margin-top: 5px; margin-bottom: 15px; }
        .table-result th, .table-result td { border: 1px solid #000; padding: 5px 6px; font-size: 10.5px; }
        .table-result th { background-color: #f3f4f6; text-align: center; font-weight: bold; }
        .category-row { background-color: #f9fafb; font-weight: bold; text-transform: uppercase; }

        .footer-container { display: flex; justify-content: space-between; align-items: flex-start; margin-top: 15px; page-break-inside: avoid; }
        .validator-info { font-size: 10.5px; }
        .validator-info td { padding: 2px 10px 2px 0; }
        
        .signature-box { text-align: center; width: 220px; font-size: 10.5px; }
        .signature-box img { margin: 4px 0; }
        .abnormal-star { color: #dc2626; font-weight: bold; margin-left: 2px; }
      </style>
    </head>
    <body>

      <table class="page-container">
        <thead class="page-header">
          <tr>
            <td>
              ${useKopSurat && kopImgBase64 ? `<div class="header-kop"><img src="${kopImgBase64}" /></div>` : '<div style="padding-top: 10px;"></div>'}

              <div class="title">LAPORAN HASIL PEMERIKSAAN LABORATORIUM</div>

              <div class="grid-info">
                <table class="info-table">
                  <tr><td width="38%">Dokter</td><td width="4%">:</td><td width="58%">${cleanText(data.dokter)}</td></tr>
                  <tr><td>Alamat Dokter</td><td>:</td><td>${cleanText(data.alamat_dokter)}</td></tr>
                  <tr><td>Nama Pasien</td><td>:</td><td>${cleanText(data.nama_pasien)}</td></tr>
                  <tr><td>Tgl.Lahir / Umur</td><td>:</td><td>${formatTglLahirDanUmur(data.tgl_lahir, data.umur)}</td></tr>
                  <tr><td>Jenis Kelamin</td><td>:</td><td>${patientGender === "L" ? "Laki-laki" : patientGender === "P" ? "Perempuan" : patientGender}</td></tr>
                  <tr><td>NIK</td><td>:</td><td>${cleanText(data.nik)}</td></tr>
                  <tr><td>No. HP/Telepon</td><td>:</td><td>${cleanText(data.no_kontak || data.no_telepon)}</td></tr>
                  <tr><td>Alamat Pasien</td><td>:</td><td>${cleanText(data.alamat)}</td></tr>
                </table>

                <table class="info-table">
                  <tr><td width="42%">No. Registrasi</td><td width="4%">:</td><td width="54%">${cleanText(data.no_reg)}</td></tr>
                  <tr><td>No. Rekam Medik</td><td>:</td><td>${cleanText(data.no_rekam_medik)}</td></tr>
                  <tr><td>Kode Laboratorium</td><td>:</td><td>${kodeLaboratorium}</td></tr>
                  <tr><td>Jenis Spesimen/Sampel</td><td>:</td><td>${cleanText(data.jenis_spesimen)}</td></tr>
                  <tr><td>Kondisi Sampel</td><td>:</td><td>${cleanText(data.kondisi_sampel)}</td></tr>
                  <tr><td>Kode Spesimen/Sampel</td><td>:</td><td>${cleanText(data.no_sampel_lab)}</td></tr>
                  <tr><td>Tgl/Jam Daftar</td><td>:</td><td>${formatDateIndo(data.tgl_daftar)} - ${formatTimeIndo(data.waktu_daftar)} WIB</td></tr>
                  <tr><td>Jam Terima/Sampling</td><td>:</td><td>${data.waktu_pengambilan ? formatTimeIndo(data.waktu_pengambilan) + " WIB" : "-"}</td></tr>
                  <tr><td>Jam Terbit Hasil</td><td>:</td><td>${data.validated_at ? formatTimeIndo(data.validated_at) + " WIB" : "Belum terbit"}</td></tr>
                </table>
              </div>
            </td>
          </tr>
        </thead>

        <tbody class="page-body">
          <tr>
            <td>
              <table class="table-result">
                <thead>
                  <tr>
                    <th style="text-align: left;">JENIS PEMERIKSAAN</th>
                    <th style="width: 15%;">HASIL</th>
                    <th style="width: 30%;">NILAI RUJUKAN</th>
                    <th style="width: 12%;">SATUAN</th>
                    <th style="width: 18%;">METODE</th>
                  </tr>
                </thead>
                <tbody>
                  <tr class="category-row">
                    <td colspan="5">${masterCategoryName}</td>
                  </tr>
                  ${tests
                    .map((test) => {
                      const status = smartAnalyzeResult(
                        test.nilai,
                        test,
                        patientGender,
                      );
                      const isAbnormal = status !== "normal" && test.nilai;

                      return `
                      <tr>
                        <td>${cleanText(test.parameter_name)}</td>
                        <td style="text-align: center; font-weight: bold;">
                          ${cleanText(test.nilai)}
                          ${isAbnormal ? '<span class="abnormal-star">*</span>' : ""}
                        </td>
                        <td style="text-align: center; vertical-align: middle;">${renderLhuReference(test, patientGender)}</td>
                        <td style="text-align: center;">${cleanText(test.satuan)}</td>
                        <td style="text-align: center; font-size: 9.5px; text-transform: uppercase;">${cleanText(test.metode)}</td>
                      </tr>
                    `;
                    })
                    .join("")}
                </tbody>
              </table>

              <div class="footer-container">
                <div class="validator-info">
                  <table>
                    <tr><td>Pemeriksa</td><td>: ${cleanText(data.pemeriksa)}</td></tr>
                    <tr><td>Verifikator</td><td>: ${cleanText(data.verifikator)}</td></tr>
                    <tr><td>Validator</td><td>: ${cleanText(data.validator || "Belum divalidasi")}</td></tr>
                    <tr><td>Tanggal Validasi</td><td>: ${data.validated_at ? formatDateIndo(data.validated_at) : "-"}</td></tr>
                  </table>
                </div>

                <div class="signature-box">
                  <p>Aceh Besar, ${data.validated_at ? formatDateIndo(data.validated_at) : formatDateIndo(new Date())}<br/>Dokter Penanggung Jawab</p>
                  
                  ${signatureMode === "qr" && qrCodeBase64 ? `<img src="${qrCodeBase64}" width="85" height="85" />` : '<div style="height: 55px;"></div>'}
                  
                  ${signatureMode === "qr" ? '<span style="font-size: 8px; color: #6b7280; display: block;">Dokumen ini ditandatangani secara elektronik</span>' : ""}
                  <p style="font-weight: bold; text-decoration: underline; margin-top: 4px;">${validatorName}</p>
                </div>
              </div>
            </td>
          </tr>
        </tbody>
      </table>

    </body>
    </html>
    `;

    const browser = await puppeteer.launch({
      headless: "new",
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });
    const page = await browser.newPage();
    await page.setContent(htmlContent, { waitUntil: "networkidle0" });

    const filename = `LHU_${data.no_reg || Date.now()}.pdf`;
    const pdfPath = path.join(PUBLIC_RESULTS_DIR, filename);

    const pdfBuffer = await page.pdf({
      format: "A4",
      printBackground: true,
      margin: { top: "10mm", right: "12mm", bottom: "10mm", left: "12mm" },
    });

    fs.writeFileSync(pdfPath, pdfBuffer);
    await browser.close();

    const baseUrl = process.env.BASE_URL || "https://lims.labkesmas-aceh.go.id";
    return `${baseUrl}/public/results/${filename}`;
  } catch (error) {
    console.error("Gagal generate PDF Patklin:", error);
    throw error;
  }
}

module.exports = { generatePatklinPdf };
