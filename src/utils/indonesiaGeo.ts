import rawGeoData from '../data/indonesiaGeo.json';

export type IslandGroupKey =
  | 'ALL'
  | 'SUMATERA'
  | 'JAWA'
  | 'BALI_NUSRA'
  | 'KALIMANTAN'
  | 'SULAWESI'
  | 'MALUKU_PAPUA';

export interface IslandGroupMeta {
  key: IslandGroupKey;
  label: string;
  center: [number, number];
  zoom: number;
}

export const INDONESIA_DEFAULT_CENTER: [number, number] = [-2.2, 118.0];
export const INDONESIA_DEFAULT_ZOOM = 5;

export const KEBUMEN_COORDS: { lat: number; lng: number; name: string } = {
  lat: -7.66844,
  lng: 109.65372,
  name: 'Kabupaten Kebumen',
};

export const ISLAND_GROUPS: IslandGroupMeta[] = [
  { key: 'ALL', label: 'Semua', center: [-2.2, 118.0], zoom: 5 },
  { key: 'SUMATERA', label: 'Sumatera', center: [0.45, 101.6], zoom: 6 },
  { key: 'JAWA', label: 'Jawa', center: [-7.25, 109.9], zoom: 7 },
  { key: 'BALI_NUSRA', label: 'Bali & Nusra', center: [-9.05, 119.5], zoom: 6 },
  { key: 'KALIMANTAN', label: 'Kalimantan', center: [-0.25, 114.1], zoom: 6 },
  { key: 'SULAWESI', label: 'Sulawesi', center: [-1.75, 121.3], zoom: 6 },
  { key: 'MALUKU_PAPUA', label: 'Maluku & Papua', center: [-3.35, 134.8], zoom: 6 },
];

export interface RawRegionRecord {
  code: string;
  provinceCode?: string;
  name: string;
  capital: string;
  lat: number;
  lng: number;
  elv: number;
  tz: number;
  area: number;
  pop: number;
}

export interface ProvinceGeoInfo {
  code: string;
  name: string;
  capital: string;
  islandGroup: Exclude<IslandGroupKey, 'ALL'>;
  lat: number;
  lng: number;
  defaultZoom: number;
  elv: number;
  tz: number;
  areaKm2: number;
  population: number;
  distanceToKebumenKm: number;
  geoSummary: string;
}

export interface RegencyGeoInfo {
  code: string;
  provinceCode: string;
  provinceName: string;
  name: string;
  capital: string;
  lat: number;
  lng: number;
  elv: number;
  tz: number;
  areaKm2: number;
  population: number;
  distanceToKebumenKm: number;
  geoSummary: string;
}

const DATASET = rawGeoData as {
  provinces: RawRegionRecord[];
  regencies: (RawRegionRecord & { provinceCode: string })[];
};

const PROVINCE_SUMMARIES: Record<string, string> = {
  '11': 'Ujung barat Sumatera yang dibentangi pegunungan Bukit Barisan, ekosistem Taman Nasional Gunung Leuser, serta pesisir Samudra Hindia dan Selat Malaka.',
  '12': 'Didominasi kaldera vulkanik Danau Toba, dataran tinggi Karo-Tapanuli, lembah sungai pantai timur menuju Selat Malaka, dan gugusan Kepulauan Nias.',
  '13': 'Bentang alam Bukit Barisan dengan gunung api aktif (Marapi, Singgalang), danau tektonik Maninjau-Singkarak, serta kepulauan pesisir Mentawai.',
  '14': 'Dataran rendah aluvial pantai timur Sumatera dengan empat sungai besar (Siak, Rokan, Kampar, Indragiri), rawa gambut luas, serta pesisir Selat Malaka.',
  '15': 'Membentang dari lereng Gunung Kerinci dan Bukit Barisan di barat hingga dataran rendah DAS Batanghari dan rawa gambut pesisir timur.',
  '16': 'Dataran rendah berawa dan aliran DAS Musi yang bermuara ke Selat Bangka, dipadukan perbukitan vulkanik Bukit Barisan di sisi barat daya.',
  '17': 'Memanjang sempit di sepanjang pesisir barat Sumatera yang langsung berhadapan dengan Samudra Hindia dan lereng curam Bukit Barisan.',
  '18': 'Gerbang selatan Sumatera dengan dataran rendah subur di timur, Pegunungan Bukit Barisan di barat, dan perairan Selat Sunda serta Teluk Lampung.',
  '19': 'Wilayah kepulauan yang terdiri dari Pulau Bangka dan Belitung dengan topografi bergelombang, pantai granit khas, dan perairan dangkal Laut Natuna Selatan.',
  '21': 'Provinsi maritim dengan ribuan pulau di jalur pelayaran strategis Selat Malaka dan Laut Natuna, didominasi wilayah laut serta perbukitan rendah.',
  '31': 'Dataran rendah pesisir Teluk Jakarta di muara 13 sungai termasuk Ciliwung dan Kepulauan Seribu di Laut Jawa sebagai pusat metropolitan nasional.',
  '32': 'Kontur beragam dari dataran rendah pantura, cekungan dataran tinggi Bandung yang dikelilingi gunung api Parahyangan, hingga pesisir selatan yang curam.',
  '33': 'Jajaran gunung api aktif (Merapi, Slamet, Sindoro-Sumbing, Dataran Tinggi Dieng), dataran aluvial pantura, serta lembah Serayu dan pesisir selatan Kebumen.',
  '34': 'Terbentang dari lereng selatan Gunung Merapi, dataran subur Kali Progo-Opak, perbukitan karst Gunungkidul, hingga pesisir selatan Samudra Hindia.',
  '35': 'Kompleks gunung api tertinggi Jawa (Semeru, Bromo, Arjuno-Welirang), lembah Sungai Brantas dan Bengawan Solo, serta Pulau Madura di utara.',
  '36': 'Dataran rendah pesisir utara Teluk Banten, kawasan perbukitan selatan dan Gunung Karang, serta Selat Sunda di ujung barat Pulau Jawa.',
  '51': 'Pulau vulkanik dengan rangkaian pegunungan tengah (Gunung Agung & Batur), terasering subur di selatan, serta terumbu karang Nusa Penida.',
  '52': 'Kepulauan vulkanik Lombok dan Sumbawa yang menaungi Gunung Rinjani dan Tambora, sabana kering di timur, serta selat laut dalam Wallacea.',
  '53': 'Provinsi kepulauan busur Nusa Tenggara (Flores, Sumba, Timor, Alor) dengan topografi berbukit kering, gunung api aktif, dan perairan laut dalam.',
  '61': 'Dilintasi garis khatulistiwa dengan dataran rendah pesisir Laut Natuna, rawa gambut, serta Sungai Kapuas sebagai sungai terpanjang di Indonesia.',
  '62': 'Dataran rendah rawa gambut luas dan ekosistem hutan hujan tropis Taman Nasional Tanjung Puting yang dialiri DAS Barito, Kahayan, dan Mentaya.',
  '63': 'Wilayah peralihan Pegunungan Meratus di timur dan dataran rawa pasang surut Sungai Barito yang subur di bagian barat serta selatan.',
  '64': 'Topografi berbukit dan lembah DAS Mahakam yang bermuara ke Selat Makassar, kaya hutan tropis serta kawasan karst Sangkulirang-Mangkalihat.',
  '65': 'Provinsi perbatasan utara Kalimantan yang memiliki bentang pegunungan pedalaman Kayan Mentarang, delta Sungai Kayan, dan Kepulauan Tarakan.',
  '71': 'Semenanjung vulkanik ujung utara Sulawesi dengan gugusan gunung api aktif, Danau Tondano, serta perairan karang Taman Laut Bunaken dan Kepulauan Sangihe-Talaud.',
  '72': 'Wilayah berbentuk semenanjung bergunung terjal dengan Lembah Palu, Danau Poso, Teluk Tomini, dan Kepulauan Banggai-Togian di zona Wallacea.',
  '73': 'Jajaran pegunungan Latimojong, dataran subur lembah Sungai Saddang dan Walanae, kawasan karst Maros-Pangkep, serta Kepulauan Selayar di selatan.',
  '74': 'Lengan tenggara Sulawesi dengan pegunungan Mekongga, rawa Aopa, teluk-teluk dalam, serta gugusan pulau Buton, Muna, dan Taman Nasional Wakatobi.',
  '75': 'Cekungan Danau Limboto yang diapit barisan perbukitan antara Laut Sulawesi di utara dan perairan tenang Teluk Tomini di selatan.',
  '76': 'Berbatasan langsung dengan Selat Makassar, terdiri dari pesisir barat sempit yang cepat menanjak ke pegunungan Quarles di bagian timur.',
  '81': 'Provinsi kepulauan bercorak bahari dengan lebih dari 1.300 pulau (Seram, Buru, Kei, Tanimbar) yang dikelilingi Laut Banda terdalam di Indonesia.',
  '82': 'Gugusan pulau vulkanik Halmahera, Ternate, Tidore, Bacan, dan Morotai pada pertemuan lempeng tektonik dan perairan dalam Laut Maluku.',
  '91': 'Pesisir utara Papua yang mencakup Jayapura, Danau Sentani, pegunungan Cycloops, lembah Sungai Mamberamo, serta Teluk Cenderawasih di Pulau Biak-Yapen.',
  '92': 'Kawasan leher burung Papua dengan jajaran Pegunungan Arfak yang sejuk, Teluk Bintuni, hutan bakau luas, serta perairan Teluk Cenderawasih.',
  '93': 'Dataran rendah rawa luas dan sabana musiman di selatan Papua (Merauke, Asmat, Boven Digoel) yang dialiri Sungai Digul menuju Laut Arafura.',
  '94': 'Membentang dari Teluk Nabire di utara melintasi lembah Danau Paniai hingga puncak bersalju abadi Pegunungan Sudirman (Puncak Jaya) dan pesisir Mimika.',
  '95': 'Satu-satunya provinsi tanpa garis pantai di Indonesia, didominasi Pegunungan Tengah Jayawijaya dan Lembah Baliem pada ketinggian rata-rata di atas 1.500 mdpl.',
  '96': 'Semenanjung Kepala Burung bagian barat dengan daratan Sorong-Tambrauw serta kepulauan karst tropis terkenal di Raja Ampat yang kaya terumbu karang.',
};

const SPECIAL_REGENCY_SUMMARIES: Record<string, string> = {
  '33.05': 'Wilayah pesisir selatan Jawa Tengah yang memadukan bentang karst Geopark Kebumen (Karangsambung–Karangbolong), dataran aluvial subur, dan perbukitan utara.',
  '33.02': 'Terletak di lereng selatan Gunung Slamet dengan dataran tinggi wisata Baturraden dan lembah aliran Sungai Serayu di selatan Jawa Tengah.',
  '33.01': 'Kabupaten terluas di Jawa Tengah dengan pesisir selatan Samudra Hindia, Pulau Nusakambangan, dan laguna estuari Segara Anakan.',
  '33.06': 'Dataran aluvial pesisir selatan di kaki Pegunungan Menoreh dan Serayu Selatan yang berbatasan langsung dengan Kebumen di sisi barat.',
  '33.07': 'Kawasan dataran tinggi vulkanik sejuk di lereng Gunung Sindoro, Sumbing, dan Dataran Tinggi Dieng dengan topografi pegunungan subur.',
  '33.04': 'Wilayah lembah Sungai Serayu dan kawasan perbukitan serta dataran tinggi Dieng yang beriklim pegunungan sejuk.',
  '33.74': 'Kota pesisir Laut Jawa dengan kombinasi dataran rendah pantai utara di bagian bawah dan perbukitan Candi-Ungaran di selatan.',
  '33.72': 'Dataran rendah subur di lembah Sungai Bengawan Solo yang menjadi simpul dataran antara Gunung Merapi dan Gunung Lawu.',
  '34.71': 'Dataran fluvio-vulkanik landai di antara lereng Gunung Merapi dan pesisir selatan, dialiri Kali Code, Winongo, dan Gajah Wong.',
  '31.71': 'Pusat pemerintahan nasional pada dataran rendah landai Teluk Jakarta dengan kepadatan urban tertinggi di tengah kawasan Jabodetabek.',
  '32.73': 'Cekungan dataran tinggi Parahyangan pada elevasi ~700 mdpl yang dikelilingi gugusan pegunungan Tangkuban Parahu dan Patuha.',
  '35.78': 'Kota pelabuhan metropolitan di muara Kali Mas dan Selat Madura dengan topografi dataran rendah pesisir timur Pulau Jawa.',
  '51.71': 'Dataran rendah pesisir selatan Pulau Bali yang berhadapan langsung dengan Selat Badung dan Samudra Hindia.',
  '12.75': 'Kota dataran rendah di pantai timur Sumatera Utara pada pertemuan Sungai Deli dan Babura dekat Selat Malaka.',
  '73.71': 'Kota maritim di pesisir barat Sulawesi Selatan yang menghadap langsung Selat Makassar dengan gugusan Pulau Spermonde.',
};

const PROVINCE_ZOOM_OVERRIDES: Record<string, number> = {
  '31': 11,
  '34': 9,
  '51': 9,
  '36': 9,
  '19': 8,
  '21': 7,
  '32': 8,
  '33': 8,
  '35': 8,
  '75': 8,
  '76': 8,
  '17': 7,
  '18': 8,
  '13': 7,
  '14': 7,
  '15': 7,
  '16': 7,
  '11': 7,
  '12': 7,
  '52': 8,
  '53': 7,
  '61': 6,
  '62': 6,
  '63': 7,
  '64': 6,
  '65': 6,
  '71': 7,
  '72': 7,
  '73': 7,
  '74': 7,
  '81': 6,
  '82': 7,
  '91': 6,
  '92': 7,
  '93': 6,
  '94': 7,
  '95': 7,
  '96': 7,
};

export function getIslandGroupForProvinceCode(code: string): Exclude<IslandGroupKey, 'ALL'> {
  const num = Number(code);
  if (num >= 11 && num <= 21) return 'SUMATERA';
  if (num >= 31 && num <= 36) return 'JAWA';
  if (num >= 51 && num <= 53) return 'BALI_NUSRA';
  if (num >= 61 && num <= 65) return 'KALIMANTAN';
  if (num >= 71 && num <= 76) return 'SULAWESI';
  return 'MALUKU_PAPUA';
}

export function calculateHaversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function calculateDistanceToKebumenKm(lat: number, lng: number): number {
  const raw = calculateHaversineKm(lat, lng, KEBUMEN_COORDS.lat, KEBUMEN_COORDS.lng);
  if (raw < 0.5) return 0;
  return Math.round(raw);
}

export function formatDistanceKm(km: number): string {
  if (!Number.isFinite(km)) return '-';
  if (km === 0) return '0 km';
  return `${km.toLocaleString('id-ID')} km`;
}

export function formatPopulation(pop: number): string {
  if (!Number.isFinite(pop) || pop <= 0) return '-';
  if (pop >= 1_000_000) {
    return `${(pop / 1_000_000).toLocaleString('id-ID', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} jt jiwa`;
  }
  return `${pop.toLocaleString('id-ID')} jiwa`;
}

export function formatAreaKm2(area: number): string {
  if (!Number.isFinite(area) || area <= 0) return '-';
  return `${area.toLocaleString('id-ID', {
    minimumFractionDigits: area < 100 ? 2 : 0,
    maximumFractionDigits: 2,
  })} km²`;
}

function timezoneLabel(tz: number): string {
  if (tz === 8) return 'WITA';
  if (tz === 9) return 'WIT';
  return 'WIB';
}

function buildRegencyGeoSummary(
  rec: RawRegionRecord,
  provinceName: string
): string {
  if (SPECIAL_REGENCY_SUMMARIES[rec.code]) {
    return SPECIAL_REGENCY_SUMMARIES[rec.code];
  }

  const isCity = /^Kota\b/i.test(rec.name);
  const isArchipelago = /kepulauan|pulau|mentawai|nias|simeulue|natuna|anambas|karimun|lingga|bintan|bangka|belitung|seribu|sangihe|talaud|sitaro|wakatobi|selayar|tanimbar|aru|morotai|raja ampat|biak|supiori|yapen|alor|rote|sabu|sumba|flores|lembata|lombok|sumbawa/i.test(
    rec.name
  );
  const density = rec.area > 0 ? Math.round(rec.pop / rec.area) : 0;

  let terrain = 'dataran rendah pesisir dan aliran sungai';
  if (rec.elv >= 900) {
    terrain = `dataran tinggi pegunungan berhawa sejuk (~${rec.elv.toLocaleString('id-ID')} mdpl)`;
  } else if (rec.elv >= 300) {
    terrain = `perbukitan hingga dataran tinggi (~${rec.elv.toLocaleString('id-ID')} mdpl)`;
  } else if (rec.elv >= 40) {
    terrain = `dataran landai hingga perbukitan bergelombang (~${rec.elv.toLocaleString('id-ID')} mdpl)`;
  } else if (isArchipelago) {
    terrain = `kawasan kepulauan pesisir tropis (~${Math.max(1, rec.elv)} mdpl)`;
  } else {
    terrain = `dataran rendah pesisir/lembah (~${Math.max(1, rec.elv)} mdpl)`;
  }

  const settlement = isCity
    ? `Pusat perkotaan di Provinsi ${provinceName} dengan kepadatan sekitar ${density.toLocaleString('id-ID')} jiwa/km²`
    : isArchipelago
    ? `Wilayah bahari dan kepulauan di Provinsi ${provinceName} berpusat di ${rec.capital}`
    : `Wilayah kabupaten di Provinsi ${provinceName} yang berpusat di ${rec.capital}`;

  return `${settlement}, berkarakter ${terrain} (zona waktu ${timezoneLabel(rec.tz)}).`;
}

export const ALL_PROVINCES_GEO: ProvinceGeoInfo[] = DATASET.provinces.map((p) => ({
  code: p.code,
  name: p.name,
  capital: p.capital,
  islandGroup: getIslandGroupForProvinceCode(p.code),
  lat: p.lat,
  lng: p.lng,
  defaultZoom: PROVINCE_ZOOM_OVERRIDES[p.code] ?? 7,
  elv: p.elv,
  tz: p.tz,
  areaKm2: p.area,
  population: p.pop,
  distanceToKebumenKm: calculateDistanceToKebumenKm(p.lat, p.lng),
  geoSummary:
    PROVINCE_SUMMARIES[p.code] ||
    `Wilayah Provinsi ${p.name} beribu kota di ${p.capital} dengan luas ${formatAreaKm2(p.area)}.`,
}));

const PROVINCE_BY_CODE = new Map<string, ProvinceGeoInfo>(
  ALL_PROVINCES_GEO.map((p) => [p.code, p])
);

export const ALL_REGENCIES_GEO: RegencyGeoInfo[] = DATASET.regencies.map((r) => {
  const provName = PROVINCE_BY_CODE.get(r.provinceCode)?.name || '';
  return {
    code: r.code,
    provinceCode: r.provinceCode,
    provinceName: provName,
    name: r.name,
    capital: r.capital,
    lat: r.lat,
    lng: r.lng,
    elv: r.elv,
    tz: r.tz,
    areaKm2: r.area,
    population: r.pop,
    distanceToKebumenKm: calculateDistanceToKebumenKm(r.lat, r.lng),
    geoSummary: buildRegencyGeoSummary(r, provName),
  };
});

const REGENCIES_BY_PROVINCE_CODE = new Map<string, RegencyGeoInfo[]>();
for (const reg of ALL_REGENCIES_GEO) {
  const list = REGENCIES_BY_PROVINCE_CODE.get(reg.provinceCode) || [];
  list.push(reg);
  REGENCIES_BY_PROVINCE_CODE.set(reg.provinceCode, list);
}

const PROVINCE_CODE_ALIASES: Record<string, string> = {
  aceh: '11',
  'nanggroe aceh darussalam': '11',
  nad: '11',
  'di aceh': '11',
  'sumatera utara': '12',
  sumut: '12',
  'sumatera barat': '13',
  sumbar: '13',
  riau: '14',
  jambi: '15',
  'sumatera selatan': '16',
  sumsel: '16',
  bengkulu: '17',
  lampung: '18',
  'bangka belitung': '19',
  'kepulauan bangka belitung': '19',
  'kep bangka belitung': '19',
  babel: '19',
  'kepulauan riau': '21',
  'kep riau': '21',
  kepri: '21',
  'jakarta raya': '31',
  'dki jakarta': '31',
  'daerah khusus ibukota jakarta': '31',
  jakarta: '31',
  'jawa barat': '32',
  jabar: '32',
  'jawa tengah': '33',
  jateng: '33',
  yogyakarta: '34',
  'di yogyakarta': '34',
  'daerah istimewa yogyakarta': '34',
  diy: '34',
  jogjakarta: '34',
  'jawa timur': '35',
  jatim: '35',
  banten: '36',
  bali: '51',
  'nusa tenggara barat': '52',
  ntb: '52',
  'nusa tenggara timur': '53',
  ntt: '53',
  'kalimantan barat': '61',
  kalbar: '61',
  'kalimantan tengah': '62',
  kalteng: '62',
  'kalimantan selatan': '63',
  kalsel: '63',
  'kalimantan timur': '64',
  kaltim: '64',
  'kalimantan utara': '65',
  kaltara: '65',
  'sulawesi utara': '71',
  sulut: '71',
  'sulawesi tengah': '72',
  sulteng: '72',
  'sulawesi selatan': '73',
  sulsel: '73',
  'sulawesi tenggara': '74',
  sultra: '74',
  gorontalo: '75',
  'sulawesi barat': '76',
  sulbar: '76',
  maluku: '81',
  'maluku utara': '82',
  malut: '82',
  papua: '91',
  'papua barat': '92',
  'papua selatan': '93',
  'papua tengah': '94',
  'papua pegunungan': '95',
  'papua barat daya': '96',
};

export function normalizeWilayahKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b(provinsi|prov\.?)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function resolveProvinceGeo(name: string | null | undefined): ProvinceGeoInfo | null {
  if (!name) return null;
  const key = normalizeWilayahKey(name);
  if (!key || key === 'belum diisi') return null;
  const aliasCode = PROVINCE_CODE_ALIASES[key];
  if (aliasCode && PROVINCE_BY_CODE.has(aliasCode)) {
    return PROVINCE_BY_CODE.get(aliasCode) || null;
  }
  const squashed = key.replace(/\s+/g, '');
  for (const prov of ALL_PROVINCES_GEO) {
    const pKey = normalizeWilayahKey(prov.name);
    if (pKey === key || pKey.replace(/\s+/g, '') === squashed) {
      return prov;
    }
  }
  return null;
}

function normalizeRegencySearchVariants(raw: string): { full: string; bare: string } {
  const cleaned = raw
    .toLowerCase()
    .replace(/\bkab\.\s*/g, 'kabupaten ')
    .replace(/\bkab\s+/g, 'kabupaten ')
    .replace(/\bkep\.\s*/g, 'kepulauan ')
    .replace(/\badministrasi\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const bare = cleaned
    .replace(/^(kabupaten|kota)\s+/i, '')
    .replace(/\s+/g, '');
  return { full: cleaned.replace(/\s+/g, ''), bare };
}

export function resolveRegencyGeo(
  name: string | null | undefined,
  provinceCode?: string
): RegencyGeoInfo | null {
  if (!name) return null;
  const norm = normalizeWilayahKey(name);
  if (!norm || norm === 'belum diisi') return null;

  const { full, bare } = normalizeRegencySearchVariants(name);
  const candidates = provinceCode
    ? REGENCIES_BY_PROVINCE_CODE.get(provinceCode) || ALL_REGENCIES_GEO
    : ALL_REGENCIES_GEO;

  for (const reg of candidates) {
    const target = normalizeRegencySearchVariants(reg.name);
    if (target.full === full) return reg;
  }
  for (const reg of candidates) {
    const target = normalizeRegencySearchVariants(reg.name);
    if (bare && target.bare === bare) return reg;
  }
  if (provinceCode) {
    // Fallback across all regencies if province code didn't match
    return resolveRegencyGeo(name);
  }
  return null;
}

export function getRegenciesForProvince(provinceCode: string): RegencyGeoInfo[] {
  return REGENCIES_BY_PROVINCE_CODE.get(provinceCode) || [];
}

export function getProvincesByIslandGroup(group: IslandGroupKey): ProvinceGeoInfo[] {
  if (group === 'ALL') return ALL_PROVINCES_GEO;
  return ALL_PROVINCES_GEO.filter((p) => p.islandGroup === group);
}

export function getProvinceDisplayShortName(name: string): string {
  if (name === 'Daerah Khusus Ibukota Jakarta') return 'DKI Jakarta';
  if (name === 'Daerah Istimewa Yogyakarta') return 'DI Yogyakarta';
  if (name === 'Kepulauan Bangka Belitung') return 'Kep. Bangka Belitung';
  return name;
}
