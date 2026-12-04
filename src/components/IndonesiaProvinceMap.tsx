import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  ArrowLeft,
  Compass,
  Globe2,
  Layers,
  MapPin,
  Mountain,
  Navigation,
  RotateCcw,
  Satellite,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import {
  ALL_PROVINCES_GEO,
  formatDistanceKm,
  getProvinceDisplayShortName,
  getProvincesByIslandGroup,
  getRegenciesForProvince,
  INDONESIA_DEFAULT_CENTER,
  INDONESIA_DEFAULT_ZOOM,
  ISLAND_GROUPS,
  IslandGroupKey,
  KEBUMEN_COORDS,
  ProvinceGeoInfo,
  RegencyGeoInfo,
  resolveProvinceGeo,
  resolveRegencyGeo,
} from '../utils/indonesiaGeo';

export interface ProvinceStatItem {
  province: string;
  male: number;
  female: number;
  total: number;
}

export interface RegencyStatItem {
  regency: string;
  male: number;
  female: number;
  total: number;
}

type BasemapMode = 'hybrid' | 'topo';

interface IndonesiaProvinceMapProps {
  provinceStats: ProvinceStatItem[];
  regencyStats?: RegencyStatItem[];
  selectedProvince: string | null;
  onSelectProvince: (province: string | null) => void;
  selectedRegency?: string | null;
  onSelectRegency?: (regency: string | null) => void;
  selectedIslandGroup?: IslandGroupKey;
  onSelectIslandGroup?: (group: IslandGroupKey) => void;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const ESRI_ATTRIBUTION =
  'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, GIS User Community';

function isValidLatLngTuple(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

function safeFlyTo(
  map: L.Map | null,
  coords: [number, number],
  zoom: number,
  options: L.ZoomPanOptions
): void {
  if (!map) return;
  const [lat, lng] = coords;
  const targetZoom = Number.isFinite(zoom) ? zoom : INDONESIA_DEFAULT_ZOOM;
  if (!isValidLatLngTuple(lat, lng)) return;

  try {
    map.invalidateSize({ animate: false });
    const size = map.getSize();
    if (!size || !Number.isFinite(size.x) || !Number.isFinite(size.y) || size.x < 16 || size.y < 16) {
      map.setView([lat, lng], targetZoom, { animate: false });
      return;
    }
    const currentCenter = map.getCenter();
    if (!currentCenter || !isValidLatLngTuple(currentCenter.lat, currentCenter.lng)) {
      map.setView([lat, lng], targetZoom, { animate: false });
      return;
    }
    map.stop();
    map.flyTo([lat, lng], targetZoom, options);
  } catch {
    try {
      map.setView([lat, lng], targetZoom, { animate: false });
    } catch {
      // ignore if map is tearing down
    }
  }
}

export const IndonesiaProvinceMap: React.FC<IndonesiaProvinceMapProps> = ({
  provinceStats,
  regencyStats = [],
  selectedProvince,
  onSelectProvince,
  selectedRegency = null,
  onSelectRegency,
  selectedIslandGroup: controlledIslandGroup,
  onSelectIslandGroup,
}) => {
  const { theme } = useTheme();
  const [internalIslandGroup, setInternalIslandGroup] = useState<IslandGroupKey>('ALL');
  const activeIslandGroup = controlledIslandGroup ?? internalIslandGroup;

  const setIslandGroup = (group: IslandGroupKey) => {
    if (onSelectIslandGroup) onSelectIslandGroup(group);
    else setInternalIslandGroup(group);
  };

  const [basemap, setBasemap] = useState<BasemapMode>('hybrid');
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayersRef = useRef<{
    hybridBase: L.TileLayer;
    hybridLabels: L.TileLayer;
    hybridRoads: L.TileLayer;
    topoBase: L.TileLayer;
  } | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const waveLayerRef = useRef<L.LayerGroup | null>(null);
  const didInitialCameraRef = useRef(false);

  const isDark = theme === 'emerald-cyber' || theme === 'midnight-astral';
  const isAstral = theme === 'midnight-astral';

  // Map province stats onto canonical 38 provinces by resolved province code
  const provinceStatsByCode = useMemo(() => {
    const map = new Map<
      string,
      {
        primaryName: string;
        male: number;
        female: number;
        total: number;
      }
    >();
    let unassigned = 0;

    for (const item of provinceStats) {
      const geo = resolveProvinceGeo(item.province);
      if (!geo) {
        unassigned += item.total;
        continue;
      }
      const existing = map.get(geo.code);
      if (existing) {
        existing.male += item.male;
        existing.female += item.female;
        existing.total += item.total;
      } else {
        map.set(geo.code, {
          primaryName: item.province,
          male: item.male,
          female: item.female,
          total: item.total,
        });
      }
    }

    let top: { name: string; total: number } | null = null;
    for (const [code, val] of map.entries()) {
      if (!top || val.total > top.total) {
        const geo = ALL_PROVINCES_GEO.find((p) => p.code === code);
        top = {
          name: getProvinceDisplayShortName(geo?.name || val.primaryName),
          total: val.total,
        };
      }
    }

    return {
      byCode: map,
      unassignedTotal: unassigned,
      mappedProvinceCount: map.size,
      topProvince: top,
    };
  }, [provinceStats]);

  const selectedProvGeo: ProvinceGeoInfo | null = useMemo(
    () => resolveProvinceGeo(selectedProvince),
    [selectedProvince]
  );

  const activeProvinceRegencies: RegencyGeoInfo[] = useMemo(() => {
    if (!selectedProvGeo) return [];
    return getRegenciesForProvince(selectedProvGeo.code);
  }, [selectedProvGeo]);

  // Map regency student stats inside active province onto canonical regency codes
  const regencyStatsByCode = useMemo(() => {
    const map = new Map<
      string,
      {
        primaryName: string;
        male: number;
        female: number;
        total: number;
      }
    >();
    if (!selectedProvGeo) return map;
    for (const item of regencyStats) {
      const geo = resolveRegencyGeo(item.regency, selectedProvGeo.code);
      if (!geo) continue;
      const existing = map.get(geo.code);
      if (existing) {
        existing.male += item.male;
        existing.female += item.female;
        existing.total += item.total;
      } else {
        map.set(geo.code, {
          primaryName: item.regency,
          male: item.male,
          female: item.female,
          total: item.total,
        });
      }
    }
    return map;
  }, [regencyStats, selectedProvGeo]);

  const selectedRegGeo: RegencyGeoInfo | null = useMemo(() => {
    if (!selectedRegency) return null;
    return resolveRegencyGeo(selectedRegency, selectedProvGeo?.code);
  }, [selectedRegency, selectedProvGeo]);

  const visibleProvinces = useMemo(
    () => getProvincesByIslandGroup(activeIslandGroup),
    [activeIslandGroup]
  );

  // Initialize Leaflet map once
  useEffect(() => {
    const el = mapContainerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: INDONESIA_DEFAULT_CENTER,
      zoom: INDONESIA_DEFAULT_ZOOM,
      minZoom: 4,
      maxZoom: 16,
      zoomControl: false,
      attributionControl: true,
      worldCopyJump: false,
    });

    const hybridBase = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      { attribution: ESRI_ATTRIBUTION, maxZoom: 18 }
    );
    const hybridLabels = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 18, opacity: 0.92 }
    );
    const hybridRoads = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 18, opacity: 0.45 }
    );
    const topoBase = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
      { attribution: ESRI_ATTRIBUTION, maxZoom: 18 }
    );

    hybridBase.addTo(map);
    hybridRoads.addTo(map);
    hybridLabels.addTo(map);

    const markersLayer = L.layerGroup().addTo(map);
    const waveLayer = L.layerGroup().addTo(map);

    mapRef.current = map;
    tileLayersRef.current = { hybridBase, hybridLabels, hybridRoads, topoBase };
    markersLayerRef.current = markersLayer;
    waveLayerRef.current = waveLayer;

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    resizeObserver.observe(el);

    return () => {
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
      tileLayersRef.current = null;
      markersLayerRef.current = null;
      waveLayerRef.current = null;
    };
  }, []);

  // Real-time Basemap Switcher
  useEffect(() => {
    const map = mapRef.current;
    const layers = tileLayersRef.current;
    if (!map || !layers) return;

    if (basemap === 'hybrid') {
      if (map.hasLayer(layers.topoBase)) map.removeLayer(layers.topoBase);
      if (!map.hasLayer(layers.hybridBase)) layers.hybridBase.addTo(map);
      if (!map.hasLayer(layers.hybridRoads)) layers.hybridRoads.addTo(map);
      if (!map.hasLayer(layers.hybridLabels)) layers.hybridLabels.addTo(map);
    } else {
      if (map.hasLayer(layers.hybridBase)) map.removeLayer(layers.hybridBase);
      if (map.hasLayer(layers.hybridRoads)) map.removeLayer(layers.hybridRoads);
      if (map.hasLayer(layers.hybridLabels)) map.removeLayer(layers.hybridLabels);
      if (!map.hasLayer(layers.topoBase)) layers.topoBase.addTo(map);
    }
  }, [basemap]);

  // Camera flyTo when selection or island group changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!didInitialCameraRef.current) {
      didInitialCameraRef.current = true;
      if (!selectedRegGeo && !selectedProvGeo && activeIslandGroup === 'ALL') {
        return;
      }
    }

    if (selectedRegGeo) {
      safeFlyTo(map, [selectedRegGeo.lat, selectedRegGeo.lng], 10, {
        duration: 1.15,
        easeLinearity: 0.25,
      });
      return;
    }

    if (selectedProvGeo) {
      safeFlyTo(map, [selectedProvGeo.lat, selectedProvGeo.lng], selectedProvGeo.defaultZoom, {
        duration: 1.15,
        easeLinearity: 0.25,
      });
      return;
    }

    const islandMeta =
      ISLAND_GROUPS.find((g) => g.key === activeIslandGroup) || ISLAND_GROUPS[0];
    safeFlyTo(map, islandMeta.center, islandMeta.zoom, {
      duration: 1.0,
      easeLinearity: 0.25,
    });
  }, [selectedProvGeo, selectedRegGeo, activeIslandGroup]);

  // Render red Bubble Wave marker + Kebumen distance geodesic line
  useEffect(() => {
    const waveLayer = waveLayerRef.current;
    if (!waveLayer) return;
    waveLayer.clearLayers();

    const activeTarget = selectedRegGeo || selectedProvGeo;
    if (!activeTarget || !isValidLatLngTuple(activeTarget.lat, activeTarget.lng)) return;

    // Reference Kebumen line & pin when selected location is away from Kebumen
    if (activeTarget.distanceToKebumenKm > 0) {
      L.polyline(
        [
          [activeTarget.lat, activeTarget.lng],
          [KEBUMEN_COORDS.lat, KEBUMEN_COORDS.lng],
        ],
        {
          color: '#f59e0b',
          weight: 2,
          dashArray: '6 6',
          opacity: 0.85,
          interactive: false,
        }
      ).addTo(waveLayer);

      const kebumenAnchorIcon = L.divIcon({
        className: 'leaflet-pin-divicon',
        iconSize: [18, 18],
        iconAnchor: [9, 9],
        html: `<div style="width:14px;height:14px;margin:2px;border-radius:9999px;background:#0ea5e9;border:2px solid #ffffff;box-shadow:0 0 10px rgba(14,165,233,0.8);"></div>`,
      });
      L.marker([KEBUMEN_COORDS.lat, KEBUMEN_COORDS.lng], {
        icon: kebumenAnchorIcon,
        zIndexOffset: 750,
      })
        .bindTooltip(
          `<div style="font-size:11px;line-height:1.4;"><strong>Kabupaten Kebumen</strong><br/><span style="color:#7dd3fc;">Titik Referensi (0 km)</span></div>`,
          { direction: 'top', offset: [0, -8], className: 'leaflet-geo-tooltip' }
        )
        .addTo(waveLayer);
    }

    // Bubble Wave Red Marker (Heartbeat core + 3 radar ripple rings)
    const bubbleWaveIcon = L.divIcon({
      className: 'leaflet-bubble-wave-icon',
      iconSize: [68, 68],
      iconAnchor: [34, 34],
      html: `
        <div class="leaflet-bubble-wave-wrap" aria-hidden="true">
          <span class="leaflet-bubble-wave-ring"></span>
          <span class="leaflet-bubble-wave-ring leaflet-bubble-wave-ring--2"></span>
          <span class="leaflet-bubble-wave-ring leaflet-bubble-wave-ring--3"></span>
          <span class="leaflet-bubble-wave-core"></span>
        </div>
      `,
    });

    const targetName = selectedRegGeo
      ? selectedRegGeo.name
      : getProvinceDisplayShortName(selectedProvGeo!.name);

    L.marker([activeTarget.lat, activeTarget.lng], {
      icon: bubbleWaveIcon,
      zIndexOffset: 1000,
    })
      .bindTooltip(
        `<div style="font-size:11px;line-height:1.45;">
          <strong style="color:#fca5a5;">${escapeHtml(targetName)}</strong><br/>
          <span>Jarak ke Kebumen: <b>${escapeHtml(formatDistanceKm(activeTarget.distanceToKebumenKm))}</b></span>
        </div>`,
        { direction: 'top', offset: [0, -14], className: 'leaflet-geo-tooltip' }
      )
      .addTo(waveLayer);
  }, [selectedProvGeo, selectedRegGeo]);

  // Render interactive Province markers OR all Kabupaten/Kota markers inside active province
  useEffect(() => {
    const markersLayer = markersLayerRef.current;
    if (!markersLayer) return;
    markersLayer.clearLayers();

    if (selectedProvGeo) {
      // Active Province Mode: render interactive pins ONLY for kabupaten/kota that have active students
      for (const reg of activeProvinceRegencies) {
        if (!isValidLatLngTuple(reg.lat, reg.lng)) continue;
        const st = regencyStatsByCode.get(reg.code);
        const total = st?.total || 0;
        if (total <= 0 || !st) continue;

        const isSelectedReg = selectedRegGeo?.code === reg.code;
        const size = Math.max(26, 16 + String(total).length * 7);
        const dotColor = isSelectedReg
          ? '#ef4444'
          : isAstral
          ? '#d97706'
          : '#059669';

        const html = `<div style="display:flex;align-items:center;justify-content:center;min-width:${size}px;height:26px;padding:0 6px;border-radius:9999px;background:${dotColor};color:#ffffff;font-family:'JetBrains Mono',monospace;font-size:10.5px;font-weight:700;border:2px solid #ffffff;box-shadow:0 3px 10px rgba(0,0,0,0.45);cursor:pointer;${
          isSelectedReg ? 'opacity:0.25;' : ''
        }">${total}</div>`;

        const icon = L.divIcon({
          className: 'leaflet-pin-divicon',
          iconSize: [size, 26],
          iconAnchor: [size / 2, 13],
          html,
        });

        const marker = L.marker([reg.lat, reg.lng], {
          icon,
          zIndexOffset: isSelectedReg ? 200 : 650,
        });

        marker.bindTooltip(
          `<div style="font-size:11px;line-height:1.45;min-width:160px;">
            <div style="font-weight:700;font-size:12px;">${escapeHtml(reg.name)}</div>
            <div><span style="color:#6ee7b7;font-weight:600;">${total} siswa aktif</span> (L ${st.male} / P ${st.female})</div>
            <div style="margin-top:2px;color:#cbd5e1;font-size:10.5px;">
              Jarak ke Kebumen: <b style="color:#fde047;">${escapeHtml(
                formatDistanceKm(reg.distanceToKebumenKm)
              )}</b>
            </div>
            <div style="margin-top:2px;color:#93c5fd;font-size:10px;">Klik untuk fokus wilayah</div>
          </div>`,
          { direction: 'top', offset: [0, -8], className: 'leaflet-geo-tooltip' }
        );

        marker.on('click', () => {
          const targetName = st.primaryName || reg.name;
          if (onSelectRegency) {
            onSelectRegency(isSelectedReg ? null : targetName);
          }
        });

        marker.addTo(markersLayer);
      }
      return;
    }

    // National / Island Group Mode: render interactive province pins ONLY for provinces with active students
    for (const prov of visibleProvinces) {
      if (!isValidLatLngTuple(prov.lat, prov.lng)) continue;
      const st = provinceStatsByCode.byCode.get(prov.code);
      const total = st?.total || 0;
      if (total <= 0 || !st) continue;

      const shortName = getProvinceDisplayShortName(prov.name);
      const badgeW = Math.max(28, 14 + String(total).length * 7);
      const badgeH = 26;
      const pinBg = isAstral ? '#d97706' : '#059669';

      const html = `<div style="display:flex;align-items:center;justify-content:center;min-width:${badgeW}px;height:${badgeH}px;padding:0 7px;border-radius:9999px;background:${pinBg};color:#ffffff;font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:700;border:2px solid #fef08a;box-shadow:0 4px 12px rgba(0,0,0,0.48);cursor:pointer;">${total}</div>`;

      const icon = L.divIcon({
        className: 'leaflet-pin-divicon',
        iconSize: [badgeW, badgeH],
        iconAnchor: [badgeW / 2, badgeH / 2],
        html,
      });

      const marker = L.marker([prov.lat, prov.lng], {
        icon,
        zIndexOffset: 600,
      });

      marker.bindTooltip(
        `<div style="font-size:11px;line-height:1.45;min-width:170px;">
          <div style="font-weight:700;font-size:12px;">${escapeHtml(shortName)}</div>
          <div><span style="color:#6ee7b7;font-weight:600;">${total} siswa aktif</span> (L ${st.male} / P ${st.female})</div>
          <div style="margin-top:2px;color:#cbd5e1;font-size:10.5px;">
            Jarak ke Kebumen: <b style="color:#fde047;">${escapeHtml(
              formatDistanceKm(prov.distanceToKebumenKm)
            )}</b>
          </div>
          <div style="margin-top:2px;color:#93c5fd;font-size:10px;">Klik untuk buka kab/kota</div>
        </div>`,
        { direction: 'top', offset: [0, -8], className: 'leaflet-geo-tooltip' }
      );

      marker.on('click', () => {
        if (onSelectRegency) onSelectRegency(null);
        onSelectProvince(st.primaryName || shortName);
      });

      marker.addTo(markersLayer);
    }
  }, [
    selectedProvGeo,
    selectedRegGeo,
    activeProvinceRegencies,
    regencyStatsByCode,
    visibleProvinces,
    provinceStatsByCode,
    isAstral,
    onSelectProvince,
    onSelectRegency,
  ]);

  const handleZoomIn = () => {
    mapRef.current?.zoomIn();
  };

  const handleZoomOut = () => {
    mapRef.current?.zoomOut();
  };

  const handleResetView = () => {
    if (onSelectRegency) onSelectRegency(null);
    onSelectProvince(null);
    setIslandGroup('ALL');
    safeFlyTo(mapRef.current, INDONESIA_DEFAULT_CENTER, INDONESIA_DEFAULT_ZOOM, {
      duration: 1.0,
      easeLinearity: 0.25,
    });
  };

  const handleIslandSelect = (groupKey: IslandGroupKey) => {
    setIslandGroup(groupKey);
    if (selectedProvGeo && groupKey !== 'ALL' && selectedProvGeo.islandGroup !== groupKey) {
      if (onSelectRegency) onSelectRegency(null);
      onSelectProvince(null);
    } else if (groupKey === 'ALL' && selectedProvGeo) {
      if (onSelectRegency) onSelectRegency(null);
      onSelectProvince(null);
    }
    const meta = ISLAND_GROUPS.find((g) => g.key === groupKey) || ISLAND_GROUPS[0];
    safeFlyTo(mapRef.current, meta.center, meta.zoom, { duration: 1.0, easeLinearity: 0.25 });
  };

  const activeLocationDetail = useMemo(() => {
    if (selectedRegGeo) {
      const regStat = regencyStatsByCode.get(selectedRegGeo.code);
      return {
        scopeLabel: getProvinceDisplayShortName(selectedRegGeo.provinceName),
        title: selectedRegGeo.name,
        distanceToKebumenKm: selectedRegGeo.distanceToKebumenKm,
        students: regStat
          ? { total: regStat.total, male: regStat.male, female: regStat.female }
          : { total: 0, male: 0, female: 0 },
      };
    }

    if (selectedProvGeo) {
      const provStat = provinceStatsByCode.byCode.get(selectedProvGeo.code);
      return {
        scopeLabel: 'Provinsi Aktif',
        title: getProvinceDisplayShortName(selectedProvGeo.name),
        distanceToKebumenKm: selectedProvGeo.distanceToKebumenKm,
        students: provStat
          ? { total: provStat.total, male: provStat.male, female: provStat.female }
          : { total: 0, male: 0, female: 0 },
      };
    }

    return null;
  }, [selectedRegGeo, selectedProvGeo, regencyStatsByCode, provinceStatsByCode]);

  const controlSurfaceClass = isAstral
    ? 'border-amber-400/35 bg-[#291807]/90 text-amber-50 hover:bg-[#3d2309]'
    : isDark
    ? 'border-emerald-400/35 bg-[#04241b]/90 text-emerald-50 hover:bg-[#073a2c]'
    : 'border-[#d9ceb4] bg-white/95 text-slate-800 hover:bg-[#fdfaf3]';

  return (
    <div className="flex h-full flex-col">
      {/* Header + Basemap Switcher */}
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2.5">
        <div className="flex items-start gap-2.5">
          <Globe2 className="mt-0.5 h-4 w-4 shrink-0 text-[#064e3b]" />
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Peta Interaktif Sebaran Siswa Indonesia
            </h3>
            <p className="text-xs text-slate-600">
              <span className="font-mono font-semibold tabular-nums">
                {provinceStatsByCode.mappedProvinceCount}
              </span>{' '}
              provinsi terdata
              {provinceStatsByCode.topProvince ? (
                <>
                  {' '}
                  · Terbanyak:{' '}
                  <span className="font-semibold text-slate-800">
                    {provinceStatsByCode.topProvince.name}
                  </span>{' '}
                  <span className="font-mono tabular-nums">
                    ({provinceStatsByCode.topProvince.total})
                  </span>
                </>
              ) : null}
            </p>
          </div>
        </div>

        {/* Real-time Basemap Switcher & Reset */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Pilihan layer peta"
            className="inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-[#e6dcc6] bg-white/80 p-0.5 dark:border-white/15 dark:bg-white/[0.05]"
          >
            <button
              type="button"
              onClick={() => setBasemap('hybrid')}
              aria-pressed={basemap === 'hybrid'}
              className={`no-hud inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                basemap === 'hybrid'
                  ? isAstral
                    ? 'bg-amber-400/25 text-white'
                    : isDark
                    ? 'bg-emerald-400/25 text-white'
                    : 'bg-[#064e3b] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Satellite className="h-3.5 w-3.5 shrink-0" />
              <span>Satelit Hybrid</span>
            </button>
            <button
              type="button"
              onClick={() => setBasemap('topo')}
              aria-pressed={basemap === 'topo'}
              className={`no-hud inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                basemap === 'topo'
                  ? isAstral
                    ? 'bg-amber-400/25 text-white'
                    : isDark
                    ? 'bg-emerald-400/25 text-white'
                    : 'bg-[#064e3b] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Mountain className="h-3.5 w-3.5 shrink-0" />
              <span>Topografi</span>
            </button>
          </div>

          {(selectedProvGeo || selectedRegGeo || activeIslandGroup !== 'ALL') && (
            <button
              type="button"
              onClick={handleResetView}
              className="no-hud inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#d9ceb4] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#064e3b] transition-colors hover:bg-[#f6f2e8]"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" />
              <span>Reset Peta</span>
            </button>
          )}
        </div>
      </div>

      {/* Quick Filter Berdasarkan Gugus Pulau */}
      <div className="mb-3 flex items-center gap-1.5 overflow-x-auto pb-0.5">
        <Compass className="mr-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
        <div
          role="group"
          aria-label="Filter cepat gugus pulau"
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#e6dcc6] bg-white/70 p-0.5 dark:border-white/15 dark:bg-white/[0.04]"
        >
          {ISLAND_GROUPS.map((group) => {
            const active = activeIslandGroup === group.key;
            return (
              <button
                key={group.key}
                type="button"
                aria-pressed={active}
                onClick={() => handleIslandSelect(group.key)}
                className={`no-hud shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  active
                    ? isAstral
                      ? 'bg-amber-400/25 text-white'
                      : isDark
                      ? 'bg-emerald-400/25 text-white'
                      : 'bg-[#064e3b] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {group.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Leaflet Map Viewport */}
      <div className="relative flex-1 overflow-hidden rounded-2xl border border-[#cbbda0] bg-slate-900 dark:border-white/15">
        <div
          ref={mapContainerRef}
          className="h-[360px] w-full sm:h-[420px]"
          aria-label="Peta interaktif Indonesia multi-layer menggunakan Leaflet"
        />

        {/* Top-left Active Breadcrumb Overlay */}
        {selectedProvGeo && (
          <div className="pointer-events-none absolute top-3 left-3 z-[450] flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                if (selectedRegGeo && onSelectRegency) {
                  onSelectRegency(null);
                } else {
                  onSelectProvince(null);
                }
              }}
              className={`no-hud pointer-events-auto inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold shadow-md backdrop-blur-md transition-colors ${controlSurfaceClass}`}
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
              <span>
                {selectedRegGeo
                  ? `Semua Kab/Kota ${getProvinceDisplayShortName(selectedProvGeo.name)}`
                  : 'Semua Provinsi'}
              </span>
            </button>
          </div>
        )}

        {/* Top-right Zoom & Center Controls */}
        <div className="absolute top-3 right-3 z-[450] flex flex-col gap-1.5">
          <button
            type="button"
            onClick={handleZoomIn}
            title="Perbesar Peta (Zoom In)"
            aria-label="Perbesar Peta"
            className={`no-hud flex h-8 w-8 items-center justify-center rounded-lg border shadow-md backdrop-blur-md transition-colors ${controlSurfaceClass}`}
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleZoomOut}
            title="Perkecil Peta (Zoom Out)"
            aria-label="Perkecil Peta"
            className={`no-hud flex h-8 w-8 items-center justify-center rounded-lg border shadow-md backdrop-blur-md transition-colors ${controlSurfaceClass}`}
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleResetView}
            title="Pusat Indonesia [-2.2, 118.0]"
            aria-label="Pusat Indonesia"
            className={`no-hud flex h-8 w-8 items-center justify-center rounded-lg border shadow-md backdrop-blur-md transition-colors ${controlSurfaceClass}`}
          >
            <Layers className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Subtle Bottom-Left Map Legend Strip */}
        <div className="pointer-events-none absolute bottom-3 left-3 z-[450] hidden items-center gap-3 rounded-lg bg-slate-950/75 px-2.5 py-1 text-[10px] font-medium text-slate-100 backdrop-blur-md sm:flex">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full border border-white bg-emerald-500" />
            Pin Siswa Aktif
          </span>
          {(selectedProvGeo || selectedRegGeo) && (
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full border border-white bg-red-500" />
              Lokasi Aktif
            </span>
          )}
        </div>
      </div>

      {/* Compact Footer Info (Active Location + Distance to Kebumen / Unassigned note) */}
      {(activeLocationDetail || (provinceStatsByCode.unassignedTotal > 0 && !selectedProvGeo)) && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#e6dcc6]/70 pt-2.5 text-xs dark:border-white/10">
          {activeLocationDetail ? (
            <>
              <div className="flex min-w-0 items-center gap-2">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-red-500" />
                <span className="truncate font-bold text-slate-900">
                  {activeLocationDetail.title}
                </span>
                <span className="text-slate-400" aria-hidden="true">
                  ·
                </span>
                <span className="truncate text-slate-600">
                  {activeLocationDetail.scopeLabel}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
                <span className="font-semibold text-[#064e3b]">
                  {activeLocationDetail.students.total} siswa (L {activeLocationDetail.students.male} / P{' '}
                  {activeLocationDetail.students.female})
                </span>
                <span className="inline-flex items-center gap-1 text-slate-600">
                  <Navigation className="h-3 w-3 shrink-0" />
                  <span>{formatDistanceKm(activeLocationDetail.distanceToKebumenKm)} ke Kebumen</span>
                </span>
              </div>
            </>
          ) : (
            <p className="font-mono text-[11px] text-slate-500 tabular-nums">
              Catatan: {provinceStatsByCode.unassignedTotal} siswa aktif belum memiliki data provinsi terisi.
            </p>
          )}
        </div>
      )}
    </div>
  );
};
