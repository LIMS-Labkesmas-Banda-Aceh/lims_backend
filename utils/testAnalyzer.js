// backend/src/utils/testAnalyzer.js

const normalizeString = (str) => {
  if (str === null || str === undefined) return "";
  return String(str).trim().replace(/[–—]/g, "-").replace(/,/g, ".");
};

const isFemale = (gender) => {
  if (!gender) return false;
  const str = String(gender).toUpperCase().trim();
  return (
    str === "P" ||
    str === "PR" ||
    str.includes("PEREM") ||
    str.includes("WANITA") ||
    str.includes("FEMALE")
  );
};

const isMale = (gender) => {
  if (!gender) return false;
  const str = String(gender).toUpperCase().trim();
  return (
    str === "L" ||
    str === "LK" ||
    str.includes("LAKI") ||
    str.includes("PRIA") ||
    str.includes("MALE")
  );
};

/**
 * Ekstraksi Nilai Rujukan Valid
 * Mengutamakan format JSON multi-gender terlebih dahulu sebelum teks biasa.
 */
const getValidReference = (testObj) => {
  if (!testObj) return "-";

  if (typeof testObj === "string") {
    const cleanStr = testObj.trim();
    if (
      cleanStr === "" ||
      cleanStr === "-" ||
      cleanStr.toLowerCase().includes("lihat parameter")
    ) {
      return "-";
    }
    return testObj;
  }

  // 1. Utamakan kandidat yang berisi JSON terstruktur
  const jsonCandidate = [
    testObj.nilai_rujukan,
    testObj.deskripsi_rujukan,
    testObj.range_normal,
  ].find(
    (val) =>
      val &&
      typeof val === "string" &&
      val.trim().startsWith("{") &&
      !val.toLowerCase().includes("lihat parameter"),
  );

  if (jsonCandidate) return jsonCandidate;

  // 2. Fallback ke prioritas teks biasa
  const candidates = [
    testObj.deskripsi_rujukan,
    testObj.range_normal,
    testObj.nilai_rujukan,
    testObj.rujukan_manual,
    testObj.formula_khusus,
  ];

  const valid = candidates.find(
    (val) =>
      val !== null &&
      val !== undefined &&
      String(val).trim() !== "" &&
      String(val).trim() !== "-" &&
      !String(val).toLowerCase().includes("lihat parameter"),
  );

  return valid || "-";
};

/**
 * Parser konfigurasi JSON atau string biasa
 */
const parseRefConfig = (rujukanInput) => {
  try {
    const rujukanString =
      typeof rujukanInput === "object"
        ? getValidReference(rujukanInput)
        : rujukanInput;

    if (!rujukanString || String(rujukanString).trim() === "") {
      return { jenis: "teks", teks_bebas: "-" };
    }

    let minified;
    if (typeof rujukanString === "string") {
      if (!rujukanString.trim().startsWith("{")) {
        return { jenis: "teks", teks_bebas: rujukanString };
      }
      try {
        minified = JSON.parse(rujukanString);
      } catch (e) {
        return { jenis: "teks", teks_bebas: rujukanString };
      }
    } else {
      minified = rujukanString;
    }

    if (minified.jenis) return minified;

    if (minified.j === "kan" || minified.jenis === "kuantitatif") {
      const rawRefs = minified.r || minified.kuantitatif?.custom_refs;
      const parsed = {
        jenis: "kuantitatif",
        is_multi:
          Boolean(minified.m) ||
          Boolean(minified.bg) ||
          Boolean(minified.is_multi) ||
          (Array.isArray(rawRefs) && rawRefs.length > 0),
        kuantitatif: {
          umum: minified.u ||
            minified.kuantitatif?.umum || { min: "", max: "" },
          custom_refs: [],
        },
      };

      if (minified.bg !== undefined) {
        if (minified.L)
          parsed.kuantitatif.custom_refs.push({
            label: "Laki-laki",
            min: minified.L.min,
            max: minified.L.max,
          });
        if (minified.P)
          parsed.kuantitatif.custom_refs.push({
            label: "Perempuan",
            min: minified.P.min,
            max: minified.P.max,
          });
      } else if (rawRefs && Array.isArray(rawRefs)) {
        parsed.kuantitatif.custom_refs = rawRefs.map((ref) => ({
          label: ref.l || ref.label,
          min: ref.mn !== undefined ? ref.mn : ref.min,
          max: ref.mx !== undefined ? ref.mx : ref.max,
        }));
      }
      return parsed;
    } else if (minified.j === "kal" || minified.jenis === "kualitatif") {
      return {
        jenis: "kualitatif",
        kualitatif: {
          opsi: minified.o || minified.kualitatif?.opsi || "Negatif, Positif",
          normal: minified.n || minified.kualitatif?.normal || "Negatif",
        },
      };
    } else if (minified.j === "txt" || minified.jenis === "teks") {
      return {
        jenis: "teks",
        teks_bebas: minified.v || minified.teks_bebas || "-",
      };
    }

    return { jenis: "teks", teks_bebas: String(rujukanString) };
  } catch {
    return { jenis: "teks", teks_bebas: "-" };
  }
};

/**
 * Format string rentang untuk tampilan laporan PDF backend
 * Menggunakan filter gender (L/P) otomatis jika tersedia
 */
const getDisplayRefRange = (configInput, gender) => {
  const refVal =
    typeof configInput === "object"
      ? getValidReference(configInput)
      : configInput;

  const config = parseRefConfig(refVal);
  if (!config) return "-";
  if (config.jenis === "teks") return config.teks_bebas || "-";
  if (config.jenis === "kualitatif")
    return `Normal: ${config.kualitatif?.normal || "-"}`;

  if (config.jenis === "kuantitatif") {
    if (config.is_multi && config.kuantitatif?.custom_refs?.length > 0) {
      const refs = config.kuantitatif.custom_refs;

      if (gender) {
        const female = isFemale(gender);
        const male = isMale(gender);

        const mappedRef = refs.find((r) => {
          const lbl = (r.label || "").toLowerCase().trim();
          if (
            male &&
            (lbl.includes("laki") ||
              lbl.includes("pria") ||
              lbl === "l" ||
              lbl === "lk" ||
              lbl.includes("male"))
          )
            return true;
          if (
            female &&
            (lbl.includes("perem") ||
              lbl.includes("wanita") ||
              lbl === "p" ||
              lbl === "pr" ||
              lbl.includes("female"))
          )
            return true;
          return false;
        });

        if (
          mappedRef &&
          mappedRef.min !== undefined &&
          mappedRef.max !== undefined &&
          (mappedRef.min !== "" || mappedRef.max !== "")
        ) {
          return `${mappedRef.label}: ${mappedRef.min} - ${mappedRef.max}`;
        }
      }

      return refs
        .map((ref) => `${ref.label}: ${ref.min}-${ref.max}`)
        .join(" | ");
    }

    const target = config.kuantitatif?.umum;
    if (
      target &&
      target.min !== undefined &&
      target.min !== "" &&
      target.max !== undefined &&
      target.max !== ""
    ) {
      return `${target.min} - ${target.max}`;
    }
  }
  return typeof refVal === "string" ? refVal : "-";
};

/**
 * Analisis Hasil laboratorium di Backend (Untuk menentukan penandaan abnormal/flag di database & PDF)
 */
const smartAnalyzeResult = (nilai, configInput, gender) => {
  if (nilai === null || nilai === undefined || String(nilai).trim() === "") {
    return "normal";
  }

  const refVal =
    typeof configInput === "object"
      ? getValidReference(configInput)
      : configInput;

  if (!refVal || String(refVal).toLowerCase().includes("lihat parameter")) {
    return "normal";
  }

  const config = parseRefConfig(refVal);
  const valStrClean = String(nilai).trim().toLowerCase();

  //  Analisis Kualitatif (Diproses sebelum konversi angka agar opsi teks/kualitatif berfungsi presisi) ===
  if (config.jenis === "kualitatif") {
    const expected = String(config.kualitatif?.normal || "")
      .trim()
      .toLowerCase();

    if (!expected) return "normal";

    // Mengecek apakah input hasil tidak sama dengan nilai rujukan normal yang dikonfigurasi
    return valStrClean !== expected ? "abnormal" : "normal";
  }

  // Konversi angka untuk analisis Kuantitatif & Teks Bebas
  const valNum = parseFloat(normalizeString(nilai));

  // Analisis Kuantitatif (JSON Format)
  if (config.jenis === "kuantitatif" && !isNaN(valNum)) {
    let target = config.kuantitatif?.umum;

    if (config.is_multi && config.kuantitatif?.custom_refs) {
      const refs = config.kuantitatif.custom_refs;
      if (gender) {
        const female = isFemale(gender);
        const male = isMale(gender);

        const mappedRef = refs.find((r) => {
          const lbl = (r.label || "").toLowerCase().trim();
          if (
            male &&
            (lbl.includes("laki") ||
              lbl.includes("pria") ||
              lbl === "l" ||
              lbl === "lk" ||
              lbl.includes("male"))
          )
            return true;
          if (
            female &&
            (lbl.includes("perem") ||
              lbl.includes("wanita") ||
              lbl === "p" ||
              lbl === "pr" ||
              lbl.includes("female"))
          )
            return true;
          return false;
        });

        if (mappedRef) target = mappedRef;
      }
    }

    if (
      target &&
      target.min !== undefined &&
      target.min !== "" &&
      target.max !== undefined &&
      target.max !== ""
    ) {
      const minVal = parseFloat(normalizeString(target.min));
      const maxVal = parseFloat(normalizeString(target.max));

      if (!isNaN(minVal) && valNum < minVal) return "low";
      if (!isNaN(maxVal) && valNum > maxVal) return "high";
      if (!isNaN(minVal) && !isNaN(maxVal)) return "normal";
    }
  }

  // Fallback Fleksibel: Analisis Teks Bebas (Regex Tingkat Lanjut)
  let rujukanStr = "";
  if (typeof configInput === "object") {
    rujukanStr = normalizeString(getValidReference(configInput));
  } else {
    rujukanStr = normalizeString(config.teks_bebas || refVal);
  }

  // Pemisah Multi-Gender Teks Bebas (L: ... | P: ...)
  if (rujukanStr.includes("|") || rujukanStr.includes(";")) {
    const parts = rujukanStr.split(/[|;]/);
    const female = isFemale(gender);
    const male = isMale(gender);

    const matchedPart = parts.find((p) => {
      const lower = p.toLowerCase();
      if (
        female &&
        (lower.includes("p") ||
          lower.includes("perem") ||
          lower.includes("wanita"))
      )
        return true;
      if (
        male &&
        (lower.includes("l") ||
          lower.includes("laki") ||
          lower.includes("pria"))
      )
        return true;
      return false;
    });

    if (matchedPart) rujukanStr = matchedPart;
  }

  const cleanStr = rujukanStr.replace(/\s+/g, "");

  // === [PERBAIKAN 2]: Percabangan Evaluasi Berbasis Angka vs Teks Bebas ===
  if (!isNaN(valNum)) {
    // Evaluasi berbasis angka dengan Regex Tangguh
    const lteMatch = cleanStr.match(/(?:<=|≤)([\d.]+)/);
    if (lteMatch) {
      const maxVal = parseFloat(lteMatch[1]);
      if (!isNaN(maxVal) && valNum > maxVal) return "high";
      return "normal";
    }

    const ltMatch = cleanStr.match(/<([\d.]+)/);
    if (ltMatch) {
      const maxVal = parseFloat(ltMatch[1]);
      if (!isNaN(maxVal) && valNum >= maxVal) return "high";
      return "normal";
    }

    const gteMatch = cleanStr.match(/(?:>=|≥)([\d.]+)/);
    if (gteMatch) {
      const minVal = parseFloat(gteMatch[1]);
      if (!isNaN(minVal) && valNum < minVal) return "low";
      return "normal";
    }

    const gtMatch = cleanStr.match(/>([\d.]+)/);
    if (gtMatch) {
      const minVal = parseFloat(gtMatch[1]);
      if (!isNaN(minVal) && valNum <= minVal) return "low";
      return "normal";
    }

    const rangeMatch = cleanStr.match(/([\d.]+)-([\d.]+)/);
    if (rangeMatch) {
      const minVal = parseFloat(rangeMatch[1]);
      const maxVal = parseFloat(rangeMatch[2]);
      if (!isNaN(minVal) && valNum < minVal) return "low";
      if (!isNaN(maxVal) && valNum > maxVal) return "high";
    }
  } else {
    // Evaluasi berbasis teks bebas murni (misal: "Tidak Terdeteksi" atau "Negatif")
    const cleanRefText = rujukanStr.trim().toLowerCase();
    if (cleanRefText && cleanRefText !== "-") {
      return valStrClean !== cleanRefText ? "abnormal" : "normal";
    }
  }

  return "normal";
};

module.exports = {
  normalizeString,
  isFemale,
  isMale,
  getValidReference,
  parseRefConfig,
  getDisplayRefRange,
  smartAnalyzeResult,
};
