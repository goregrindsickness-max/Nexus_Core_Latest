import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Cloud,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Compass,
  MapPin,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sun,
  Wind,
} from 'lucide-react';
import WeatherCanvasBackdrop, { WeatherAtmosphericKind } from './WeatherCanvasBackdrop';
import { resolveLocationCoordinates } from '../../../lib/geoResolution';
import { useLocalePreferences } from '../../../utils/localePreferences';

function toCelsius(tempF: number): number {
  return Math.round(((tempF - 32) * 5) / 9);
}

function mphToKmh(mph: number): number {
  return Math.round(mph * 1.60934);
}

function formatTempDisplay(tempF: number, isMetric: boolean): string {
  return isMetric ? `${toCelsius(tempF)}°C` : `${Math.round(tempF)}°F`;
}

function convertTempString(raw: string, isMetric: boolean): string {
  if (!raw || raw === '---') return raw;
  const match = raw.match(/(-?\d+(?:\.\d+)?)\s*°\s*([FC])/i);
  if (!match) return raw;
  const val = parseFloat(match[1]);
  const unit = match[2].toUpperCase();
  if (isMetric && unit === 'F') return `${toCelsius(val)}°C`;
  if (!isMetric && unit === 'C') return `${Math.round((val * 9) / 5 + 32)}°F`;
  return `${Math.round(val)}°${unit}`;
}

function convertWindString(raw: string, isMetric: boolean): string {
  if (!raw || raw === '...') return raw;
  const match = raw.match(/(\d+(?:\.\d+)?)\s*(mph|km\/h|kph)/i);
  if (!match) return raw;
  const val = parseFloat(match[1]);
  const unit = match[2].toLowerCase();
  if (isMetric && unit === 'mph') return `${mphToKmh(val)} km/h`;
  if (!isMetric && unit !== 'mph') return `${Math.round(val / 1.60934)} mph`;
  return raw;
}

export interface DailyForecastItem {
  day: string;
  dateStr?: string;
  tempMax: string;
  tempMin: string;
  condition: string;
  iconType: WeatherAtmosphericKind | string;
  precipChance: number;
}

export interface StopWeatherPayload {
  temp: string;
  tempValue: number;
  feelsLike: string;
  feelsLikeValue: number;
  precipChance: number;
  wind: string;
  windMph: number;
  humidity: string;
  condition: string;
  iconType: WeatherAtmosphericKind;
  isNight: boolean;
  locationHeader: string;
  isShowDateMatched?: boolean;
  forecast: DailyForecastItem[];
}

interface TourWeatherPanelProps {
  shows?: any[];
  sortedShows?: any[];
  currentOrNextShow?: any;
  localWeather: {
    temp: string;
    tempValue?: number;
    feelsLike?: string;
    precipChance?: number;
    windMph?: number;
    isNight?: boolean;
    condition: string;
    wind: string;
    humidity: string;
    cityName: string;
    iconType: 'clear' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'thunder' | 'unknown';
    forecast: {
      day: string;
      tempMax: string;
      tempMin: string;
      condition: string;
      iconType: string;
      precipChance?: number;
    }[];
  } | null;
  weatherLoading: boolean;
  weatherError: string | null;
  fetchLocalWeather: () => void;
  getShowWeatherAndWarnings?: (show: any) => {
    temp: number;
    conditions: string;
    warnings: Array<{ title: string; description: string; color: string }>;
  };
}

const stopForecastCache = new Map<string, StopWeatherPayload>();
const openMeteoGeoCache = new Map<string, { lat: number; lng: number; label: string }>();

function mapWmoCode(code: number): { condition: string; iconType: WeatherAtmosphericKind } {
  if (code === 0) return { condition: 'Clear Sky', iconType: 'clear' };
  if ([1, 2, 3].includes(code)) return { condition: 'Partly Cloudy', iconType: 'cloudy' };
  if ([45, 48].includes(code)) return { condition: 'Dense Fog', iconType: 'fog' };
  if ([51, 53, 55, 56, 57].includes(code)) return { condition: 'Light Drizzle', iconType: 'drizzle' };
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return { condition: 'Rain Showers', iconType: 'rain' };
  if ([71, 73, 75, 77, 85, 86].includes(code)) return { condition: 'Snow / Ice', iconType: 'snow' };
  if ([95, 96, 99].includes(code)) return { condition: 'Thunderstorm', iconType: 'thunder' };
  return { condition: 'Partly Cloudy', iconType: 'cloudy' };
}

function parseShowDateMs(show: any): number {
  const raw = show?.date || show?.show_date || '';
  if (!raw) return Number.MAX_SAFE_INTEGER;
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(String(raw).trim())
    ? `${String(raw).trim()}T12:00:00`
    : String(raw);
  const ts = Date.parse(iso);
  return Number.isFinite(ts) ? ts : Number.MAX_SAFE_INTEGER;
}

function getShowIsoDate(show: any): string {
  const raw = String(show?.date || show?.show_date || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const d = new Date(raw);
  if (isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

function formatPillDate(show: any): string {
  const raw = show?.date || show?.show_date || '';
  if (!raw) return 'TBD';
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(String(raw).trim())
    ? `${String(raw).trim()}T12:00:00`
    : String(raw);
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(raw);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function buildStopCityState(show: any): string {
  const city = String(show?.city || '').trim();
  const state = String(show?.state_province || show?.state || '').trim();
  if (city && state) return `${city}, ${state}`;
  if (city) return city;
  return String(show?.venue_name || show?.name || show?.festival_name || 'Tour Stop').trim();
}

async function resolveShowLatLng(show: any): Promise<{ lat: number; lng: number; label: string }> {
  const rawLat = Number(show?.latitude ?? show?.lat);
  const rawLng = Number(show?.longitude ?? show?.lng);
  const cityState = buildStopCityState(show);

  if (Number.isFinite(rawLat) && Number.isFinite(rawLng) && (rawLat !== 0 || rawLng !== 0)) {
    return { lat: rawLat, lng: rawLng, label: cityState };
  }

  const queryKey = [show?.city, show?.state_province || show?.state, show?.country]
    .filter(Boolean)
    .join(', ')
    .trim() || cityState;

  if (openMeteoGeoCache.has(queryKey.toLowerCase())) {
    return openMeteoGeoCache.get(queryKey.toLowerCase())!;
  }

  // Try Open-Meteo free geocoding API first
  const citySearch = String(show?.city || cityState).trim();
  if (citySearch) {
    try {
      const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
        citySearch
      )}&count=5&language=en&format=json`;
      const res = await fetch(geoUrl);
      if (res.ok) {
        const data = await res.json();
        const results: any[] = Array.isArray(data?.results) ? data.results : [];
        const targetState = String(show?.state_province || show?.state || '').trim().toLowerCase();
        const matched =
          results.find(
            (r) =>
              targetState &&
              (String(r?.admin1 || '').toLowerCase().includes(targetState) ||
                String(r?.admin1_code || '').toLowerCase() === targetState)
          ) || results[0];
        if (matched && Number.isFinite(Number(matched.latitude)) && Number.isFinite(Number(matched.longitude))) {
          const resolved = {
            lat: Number(matched.latitude),
            lng: Number(matched.longitude),
            label: cityState,
          };
          openMeteoGeoCache.set(queryKey.toLowerCase(), resolved);
          return resolved;
        }
      }
    } catch {
      // Fall back to curated local tour market database
    }
  }

  const local = resolveLocationCoordinates({
    city: show?.city,
    state: show?.state_province || show?.state,
    country: show?.country,
    venueName: show?.venue_name || show?.name,
    festivalName: show?.festival_name,
  });

  const fallback = {
    lat: local.lat,
    lng: local.lng,
    label: cityState,
  };
  openMeteoGeoCache.set(queryKey.toLowerCase(), fallback);
  return fallback;
}

function buildFallbackForecast(
  baseTemp: number,
  baseIcon: WeatherAtmosphericKind,
  isMetric = false
): DailyForecastItem[] {
  const weekdayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const todayIdx = new Date().getDay();
  const basePrecip =
    baseIcon === 'thunder' ? 80 : baseIcon === 'rain' ? 65 : baseIcon === 'drizzle' ? 45 : baseIcon === 'snow' ? 60 : 10;
  const tempUnit = isMetric ? '°C' : '°F';
  const lowSpread = isMetric ? 6 : 11;

  return [1, 2, 3].map((offset) => {
    const day = weekdayNames[(todayIdx + offset) % 7];
    const delta = offset === 1 ? (isMetric ? 2 : 3) : offset === 2 ? -2 : 1;
    const maxT = Math.round(baseTemp + delta);
    const minT = Math.round(baseTemp - lowSpread - delta / 2);
    const p = Math.max(0, Math.min(95, basePrecip + (offset === 1 ? 5 : offset === 2 ? -10 : 0)));
    const iconType: WeatherAtmosphericKind =
      offset === 2 && baseIcon === 'rain' ? 'cloudy' : baseIcon;
    const condition =
      iconType === 'clear'
        ? 'Clear Sky'
        : iconType === 'rain'
        ? 'Showers'
        : iconType === 'thunder'
        ? 'Storm Risk'
        : iconType === 'snow'
        ? 'Snow Flurries'
        : 'Partly Cloudy';

    return {
      day,
      tempMax: `${maxT}${tempUnit}`,
      tempMin: `${minT}${tempUnit}`,
      condition,
      iconType,
      precipChance: p,
    };
  });
}

export default function TourWeatherPanel({
  shows = [],
  sortedShows = [],
  currentOrNextShow,
  localWeather,
  weatherLoading,
  weatherError,
  fetchLocalWeather,
  getShowWeatherAndWarnings,
}: TourWeatherPanelProps) {
  const { preferences: localePrefs } = useLocalePreferences();
  const isMetric = localePrefs.distanceUnit === 'km';

  // Build chronological upcoming shows list for the Location Switcher pills
  const upcomingShows = useMemo(() => {
    const base = Array.isArray(sortedShows) && sortedShows.length > 0 ? sortedShows : shows;
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const cutoff = startOfToday.getTime();
    return [...(base || [])]
      .filter((s) => {
        if (!s || s.status === 'canceled' || s.status === 'cancelled') return false;
        return parseShowDateMs(s) >= cutoff;
      })
      .sort((a, b) => parseShowDateMs(a) - parseShowDateMs(b));
  }, [sortedShows, shows]);

  // 'gps' or show.id
  const [selectedStopKey, setSelectedStopKey] = useState<string>('gps');
  const [stopWeather, setStopWeather] = useState<StopWeatherPayload | null>(null);
  const [stopLoading, setStopLoading] = useState<boolean>(false);
  const [refreshNonce, setRefreshNonce] = useState<number>(0);

  const selectedShow = useMemo(() => {
    if (selectedStopKey === 'gps') return null;
    return upcomingShows.find((s) => (s.id || s.name) === selectedStopKey) || null;
  }, [selectedStopKey, upcomingShows]);

  // Fetch Open-Meteo forecast when an upcoming show pill is selected
  useEffect(() => {
    if (!selectedShow) {
      setStopWeather(null);
      setStopLoading(false);
      return;
    }

    const showKey = `${selectedShow.id || selectedShow.name}_${getShowIsoDate(selectedShow)}_${isMetric ? 'c' : 'f'}`;
    if (refreshNonce === 0 && stopForecastCache.has(showKey)) {
      setStopWeather(stopForecastCache.get(showKey)!);
      setStopLoading(false);
      return;
    }

    let cancelled = false;
    setStopLoading(true);

    (async () => {
      const tempUnit = isMetric ? '°C' : '°F';
      const windUnit = isMetric ? 'km/h' : 'mph';
      const defaultTemp = isMetric ? 20 : 68;
      const defaultMax = isMetric ? 21 : 70;
      const defaultMin = isMetric ? 11 : 52;
      const defaultWind = isMetric ? 16 : 10;

      try {
        const { lat, lng, label } = await resolveShowLatLng(selectedShow);
        const showIsoDate = getShowIsoDate(selectedShow);
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(
          4
        )}&longitude=${lng.toFixed(
          4
        )}&current=temperature_2m,apparent_temperature,precipitation_probability,is_day,relative_humidity_2m,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,apparent_temperature_max,weather_code,precipitation_probability_max,wind_speed_10m_max&temperature_unit=${
          isMetric ? 'celsius' : 'fahrenheit'
        }&wind_speed_unit=${isMetric ? 'kmh' : 'mph'}&timezone=auto&forecast_days=14`;

        const res = await fetch(url);
        if (!res.ok) throw new Error('Open-Meteo request failed');
        const data = await res.json();

        const dailyTimes: string[] = Array.isArray(data?.daily?.time) ? data.daily.time : [];
        const matchedIdx = showIsoDate ? dailyTimes.indexOf(showIsoDate) : -1;

        const current = data?.current || {};
        const useDailyMatch = matchedIdx > 0;

        const code = useDailyMatch
          ? Number(data.daily.weather_code?.[matchedIdx] ?? current.weather_code ?? 0)
          : Number(current.weather_code ?? 0);
        const mapped = mapWmoCode(code);

        const tempNum = useDailyMatch
          ? Math.round(Number(data.daily.temperature_2m_max?.[matchedIdx] ?? current.temperature_2m ?? defaultTemp))
          : Math.round(Number(current.temperature_2m ?? defaultTemp));

        const feelsNum = useDailyMatch
          ? Math.round(
              Number(
                data.daily.apparent_temperature_max?.[matchedIdx] ??
                  data.daily.temperature_2m_max?.[matchedIdx] ??
                  tempNum
              )
            )
          : Math.round(Number(current.apparent_temperature ?? current.temperature_2m ?? tempNum));

        const windNum = useDailyMatch
          ? Math.round(Number(data.daily.wind_speed_10m_max?.[matchedIdx] ?? current.wind_speed_10m ?? defaultWind))
          : Math.round(Number(current.wind_speed_10m ?? defaultWind));

        const windMphNormalized = isMetric ? Math.round(windNum / 1.60934) : windNum;

        const precipNum = useDailyMatch
          ? Math.round(Number(data.daily.precipitation_probability_max?.[matchedIdx] ?? 0))
          : Math.round(
              Number(
                current.precipitation_probability ??
                  data.daily?.precipitation_probability_max?.[0] ??
                  0
              )
            );

        const humNum = Math.round(Number(current.relative_humidity_2m ?? 55));
        const isNightVal = current.is_day === 0;

        // Build 3-day window starting at matched show date (or today if outside 14-day window)
        const startIdx = matchedIdx >= 0 ? Math.min(matchedIdx, Math.max(0, dailyTimes.length - 3)) : 0;
        const forecastDays: DailyForecastItem[] = [];
        for (let i = startIdx; i < Math.min(startIdx + 3, dailyTimes.length); i++) {
          const dCode = Number(data.daily.weather_code?.[i] ?? 0);
          const dMapped = mapWmoCode(dCode);
          const dateObj = new Date(dailyTimes[i] + 'T12:00:00');
          const dayLabel =
            i === matchedIdx
              ? `${dateObj.toLocaleDateString(undefined, { weekday: 'short' })} · GIG`
              : dateObj.toLocaleDateString(undefined, { weekday: 'short' });

          forecastDays.push({
            day: dayLabel,
            dateStr: dailyTimes[i],
            tempMax: `${Math.round(Number(data.daily.temperature_2m_max?.[i] ?? defaultMax))}${tempUnit}`,
            tempMin: `${Math.round(Number(data.daily.temperature_2m_min?.[i] ?? defaultMin))}${tempUnit}`,
            condition: dMapped.condition,
            iconType: dMapped.iconType,
            precipChance: Math.round(Number(data.daily.precipitation_probability_max?.[i] ?? 0)),
          });
        }

        const payload: StopWeatherPayload = {
          temp: `${tempNum}${tempUnit}`,
          tempValue: tempNum,
          feelsLike: `${feelsNum}${tempUnit}`,
          feelsLikeValue: feelsNum,
          precipChance: precipNum,
          wind: `${windNum} ${windUnit}`,
          windMph: windMphNormalized,
          humidity: `${humNum}%`,
          condition: mapped.condition,
          iconType: mapped.iconType,
          isNight: isNightVal,
          locationHeader: `STOP: ${label.toUpperCase()} · ${formatPillDate(selectedShow).toUpperCase()}`,
          isShowDateMatched: matchedIdx >= 0,
          forecast:
            forecastDays.length > 0 ? forecastDays : buildFallbackForecast(tempNum, mapped.iconType, isMetric),
        };

        stopForecastCache.set(showKey, payload);
        if (!cancelled) {
          setStopWeather(payload);
        }
      } catch {
        if (!cancelled) {
          const fallbackTemp = isMetric ? 20 : 68;
          setStopWeather({
            temp: `${fallbackTemp}${tempUnit}`,
            tempValue: fallbackTemp,
            feelsLike: `${fallbackTemp}${tempUnit}`,
            feelsLikeValue: fallbackTemp,
            precipChance: 15,
            wind: isMetric ? '16 km/h' : '10 mph',
            windMph: 10,
            humidity: '54%',
            condition: 'Partly Cloudy',
            iconType: 'cloudy',
            isNight: false,
            locationHeader: `STOP: ${buildStopCityState(selectedShow).toUpperCase()} · ${formatPillDate(
              selectedShow
            ).toUpperCase()}`,
            forecast: buildFallbackForecast(fallbackTemp, 'cloudy', isMetric),
          });
        }
      } finally {
        if (!cancelled) {
          setStopLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedShow, refreshNonce, isMetric]);

  // Resolve active display metrics (either Selected Show Stop or Current GPS)
  const activeMetrics: StopWeatherPayload = useMemo(() => {
    if (selectedStopKey !== 'gps' && stopWeather) {
      return stopWeather;
    }

    const hour = new Date().getHours();
    const defaultIsNight = hour < 6 || hour >= 20;

    if (localWeather) {
      const parsedTempF =
        typeof localWeather.tempValue === 'number'
          ? localWeather.tempValue
          : parseInt(localWeather.temp, 10) || 68;
      const displayTempVal = isMetric && !/°C/i.test(localWeather.temp) ? toCelsius(parsedTempF) : parsedTempF;
      const parsedWindMph =
        typeof localWeather.windMph === 'number'
          ? localWeather.windMph
          : parseInt(localWeather.wind, 10) || 9;
      const iconKind: WeatherAtmosphericKind =
        localWeather.iconType === 'unknown' ? 'cloudy' : localWeather.iconType;
      const defaultPrecip =
        typeof localWeather.precipChance === 'number'
          ? localWeather.precipChance
          : iconKind === 'thunder'
          ? 85
          : iconKind === 'rain'
          ? 70
          : iconKind === 'drizzle'
          ? 50
          : iconKind === 'snow'
          ? 65
          : 10;

      const forecastList: DailyForecastItem[] =
        Array.isArray(localWeather.forecast) && localWeather.forecast.length > 0
          ? localWeather.forecast.map((f) => ({
              day: f.day,
              tempMax: convertTempString(f.tempMax, isMetric),
              tempMin: convertTempString(f.tempMin, isMetric),
              condition: f.condition,
              iconType: f.iconType,
              precipChance:
                typeof f.precipChance === 'number'
                  ? f.precipChance
                  : f.iconType === 'thunder'
                  ? 80
                  : f.iconType === 'rain' || f.iconType === 'drizzle'
                  ? 60
                  : f.iconType === 'snow'
                  ? 55
                  : 0,
            }))
          : buildFallbackForecast(displayTempVal, iconKind, isMetric);

      const convertedTemp = convertTempString(localWeather.temp, isMetric);
      const convertedFeels = convertTempString(localWeather.feelsLike || localWeather.temp, isMetric);

      return {
        temp: convertedTemp,
        tempValue: displayTempVal,
        feelsLike: convertedFeels,
        feelsLikeValue: parseInt(convertedFeels, 10) || displayTempVal,
        precipChance: defaultPrecip,
        wind: convertWindString(localWeather.wind, isMetric),
        windMph: parsedWindMph,
        humidity: localWeather.humidity,
        condition: localWeather.condition,
        iconType: iconKind,
        isNight: typeof localWeather.isNight === 'boolean' ? localWeather.isNight : defaultIsNight,
        locationHeader: `GPS: ${localWeather.cityName}`,
        forecast: forecastList,
      };
    }

    // Fallback when GPS is still loading or blocked
    const fallbackShow = currentOrNextShow || upcomingShows[0];
    const fallbackCity = fallbackShow ? buildStopCityState(fallbackShow) : 'Tour Corridor';
    const fallbackTempVal = isMetric ? 20 : 68;
    const fallbackFeelsVal = isMetric ? 19 : 67;
    return {
      temp: weatherLoading ? '---' : `${fallbackTempVal}${isMetric ? '°C' : '°F'}`,
      tempValue: fallbackTempVal,
      feelsLike: weatherLoading ? '---' : `${fallbackFeelsVal}${isMetric ? '°C' : '°F'}`,
      feelsLikeValue: fallbackFeelsVal,
      precipChance: 10,
      wind: weatherLoading ? '...' : isMetric ? '18 km/h' : '11 mph',
      windMph: 11,
      humidity: weatherLoading ? '...' : '56%',
      condition: weatherLoading
        ? 'Scanning GPS...'
        : weatherError
        ? 'Est. Corridor Conditions'
        : 'Partly Cloudy',
      iconType: 'cloudy',
      isNight: defaultIsNight,
      locationHeader: weatherLoading
        ? 'SCANNING GPS SATELLITES'
        : weatherError
        ? `GPS: FALLBACK (${fallbackCity.toUpperCase()})`
        : 'GPS: CURRENT LOCATION',
      forecast: buildFallbackForecast(fallbackTempVal, 'cloudy', isMetric),
    };
  }, [
    selectedStopKey,
    stopWeather,
    localWeather,
    weatherLoading,
    weatherError,
    currentOrNextShow,
    upcomingShows,
    isMetric,
  ]);

  // Compute Load-In / Load-Out Window status badge based on outdoor stage, rain/lightning, freezing (<34°F / <1°C), or high wind (>35 mph / >56 km/h)
  const loadInWindowStatus = useMemo(() => {
    const activeShowObj = selectedShow || currentOrNextShow;
    const showTitle = String(
      activeShowObj?.festival_name || activeShowObj?.venue_name || activeShowObj?.name || ''
    ).toLowerCase();
    const isOutdoorStage =
      showTitle.includes('fest') ||
      showTitle.includes('park') ||
      showTitle.includes('outdoor') ||
      showTitle.includes('amphitheater') ||
      showTitle.includes('garden') ||
      showTitle.includes('fairground');

    const { iconType, tempValue, windMph, precipChance } = activeMetrics;

    if (iconType === 'thunder') {
      return {
        label: isOutdoorStage
          ? 'Lightning Hold Risk · Outdoor Stage'
          : 'Storm Alert · Cover Cases at Load-In',
        tone: 'bg-rose-500/15 border-rose-500/40 text-rose-300',
        isAlert: true,
      };
    }

    if ((isMetric ? tempValue < 1 : tempValue < 34) || iconType === 'snow') {
      return {
        label: `Freezing Transit (${activeMetrics.temp}) · Ice & Tube Warmup Alert`,
        tone: 'bg-rose-500/15 border-rose-500/40 text-rose-300',
        isAlert: true,
      };
    }

    if (windMph > 35) {
      return {
        label: `High Crosswind (${activeMetrics.wind}) · Van & Trailer Alert`,
        tone: 'bg-amber-500/15 border-amber-500/40 text-amber-300',
        isAlert: true,
      };
    }

    if (iconType === 'rain' || iconType === 'drizzle' || precipChance >= 45) {
      return {
        label: isOutdoorStage
          ? `Outdoor Stage Rain Risk (${precipChance}%) · Prep Stage Tarps`
          : `Wet Load-In Dock (${precipChance}% Precip) · Cover Racks`,
        tone: 'bg-amber-500/15 border-amber-500/40 text-amber-300',
        isAlert: true,
      };
    }

    return {
      label: 'Clear Load-In / Load-Out Window',
      tone: 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300',
      isAlert: false,
    };
  }, [activeMetrics, selectedShow, currentOrNextShow, isMetric]);

  const isRefreshing = selectedStopKey === 'gps' ? weatherLoading : stopLoading;

  const renderHeroIcon = () => {
    if (isRefreshing) {
      return <RefreshCw className="w-7 h-7 text-white animate-spin shrink-0 drop-shadow" />;
    }
    switch (activeMetrics.iconType) {
      case 'clear':
        return activeMetrics.isNight ? (
          <Moon className="w-7 h-7 text-sky-100 shrink-0 drop-shadow-[0_0_10px_rgba(186,230,253,0.75)]" />
        ) : (
          <Sun className="w-7 h-7 text-amber-200 shrink-0 drop-shadow-[0_0_12px_rgba(253,224,71,0.85)]" />
        );
      case 'cloudy':
        return <CloudSun className="w-7 h-7 text-white shrink-0 drop-shadow-[0_2px_8px_rgba(15,23,42,0.45)]" />;
      case 'fog':
        return <Cloud className="w-7 h-7 text-slate-100 shrink-0 drop-shadow-[0_2px_8px_rgba(15,23,42,0.4)]" />;
      case 'drizzle':
        return <CloudRain className="w-7 h-7 text-sky-100 shrink-0 drop-shadow-[0_2px_8px_rgba(15,23,42,0.5)]" />;
      case 'rain':
        return <CloudRain className="w-7 h-7 text-sky-100 shrink-0 drop-shadow-[0_2px_8px_rgba(15,23,42,0.55)]" />;
      case 'snow':
        return <CloudSnow className="w-7 h-7 text-white shrink-0 drop-shadow-[0_0_10px_rgba(224,242,254,0.75)]" />;
      case 'thunder':
        return <CloudLightning className="w-7 h-7 text-amber-200 shrink-0 drop-shadow-[0_0_12px_rgba(251,191,36,0.8)]" />;
      default:
        return <Compass className="w-7 h-7 text-white/90 shrink-0" />;
    }
  };

  const todayForecast = activeMetrics.forecast?.[0];

  return (
    <div className="space-y-4 text-left font-sans">
      {/* STOP-BY-STOP LOCATION SWITCHER PILL STRIP */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest font-bold">
            Tour Stop Weather Switcher
          </span>
          <span className="text-[9px] font-mono text-zinc-600 tabular-nums">
            {upcomingShows.length > 0
              ? `GPS + ${upcomingShows.length} scheduled ${upcomingShows.length === 1 ? 'stop' : 'stops'}`
              : 'Live GPS'}
          </span>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedStopKey('gps')}
            className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] font-mono transition-colors cursor-pointer ${
              selectedStopKey === 'gps'
                ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300 font-bold'
                : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
            }`}
          >
            <MapPin className="w-3 h-3 shrink-0" />
            <span>Current GPS</span>
          </button>

          {upcomingShows.map((show, idx) => {
            const key = show.id || show.name || `stop-${idx}`;
            const isActive = selectedStopKey === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setSelectedStopKey(key)}
                className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] font-mono transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300 font-bold'
                    : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                }`}
              >
                <Calendar className="w-3 h-3 shrink-0" />
                <span className="max-w-[150px] truncate">{buildStopCityState(show)}</span>
                <span className="text-zinc-600">·</span>
                <span className="tabular-nums">{formatPillDate(show)}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* HERO WEATHER READOUT WITH REALISTIC LUMINOUS HTML5 ATMOSPHERIC SKY */}
      <div className="relative rounded-2xl overflow-hidden border border-white/15 ring-1 ring-inset ring-white/15 shadow-[0_14px_36px_rgba(0,0,0,0.45)] min-h-[184px] flex flex-col justify-between bg-slate-900">
        {/* Realistic HTML5 Canvas Atmospheric Layer */}
        <WeatherCanvasBackdrop
          condition={activeMetrics.iconType}
          isNight={activeMetrics.isNight}
          windMph={activeMetrics.windMph}
        />

        {/* Measured Legibility Scrim — preserves vivid sky & sun/moon while ensuring AA+ contrast on left text */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-slate-950/55 via-slate-950/22 to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/50 via-transparent to-slate-950/15"
        />

        {/* Foreground Atmospheric Content */}
        <div className="relative z-10 p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
          {/* Top Location & Refresh Row */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <MapPin className="w-3.5 h-3.5 text-white/85 shrink-0 drop-shadow-[0_1px_4px_rgba(0,0,0,0.45)]" />
              <span className="text-xs font-semibold text-white tracking-wide truncate drop-shadow-[0_1px_6px_rgba(0,0,0,0.5)]">
                {activeMetrics.locationHeader.replace(/^GPS:\s*/i, '')}
              </span>
              <span aria-hidden="true" className="text-white/45 text-xs shrink-0">·</span>
              <span className="text-[11px] font-medium text-white/80 shrink-0 drop-shadow-[0_1px_4px_rgba(0,0,0,0.45)]">
                {selectedStopKey === 'gps' ? 'Live GPS' : activeMetrics.isShowDateMatched ? 'Show Day' : 'Tour Stop'}
              </span>
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (selectedStopKey === 'gps') {
                  fetchLocalWeather();
                } else {
                  setRefreshNonce((n) => n + 1);
                }
              }}
              className="w-9 h-9 rounded-xl bg-slate-950/30 hover:bg-slate-950/50 text-white/90 hover:text-white border border-white/20 backdrop-blur-md transition-colors flex items-center justify-center cursor-pointer shrink-0 shadow-sm"
              title="Refresh forecast"
              aria-label="Refresh weather forecast"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-emerald-300' : ''}`} />
            </button>
          </div>

          {/* Primary Temperature & Condition Row */}
          <div className="flex flex-wrap items-end justify-between gap-4 pt-1">
            <div className="flex items-center gap-3.5">
              <div className="w-13 h-13 rounded-2xl bg-white/15 border border-white/25 backdrop-blur-md shadow-[inset_0_1px_1px_rgba(255,255,255,0.4),0_8px_20px_rgba(0,0,0,0.22)] flex items-center justify-center shrink-0">
                {renderHeroIcon()}
              </div>
              <div>
                <span className="text-4xl sm:text-5xl text-white font-bold tracking-tight tabular-nums leading-none drop-shadow-[0_2px_12px_rgba(0,0,0,0.45)] block">
                  {activeMetrics.temp}
                </span>
                <p className="text-sm sm:text-base text-white/95 font-medium mt-1 drop-shadow-[0_1px_6px_rgba(0,0,0,0.5)]">
                  {activeMetrics.condition}
                </p>
              </div>
            </div>

            <div className="text-left sm:text-right space-y-0.5">
              <p className="text-xs font-mono text-white/90 tabular-nums drop-shadow-[0_1px_6px_rgba(0,0,0,0.55)]">
                Feels like <span className="text-white font-bold">{activeMetrics.feelsLike}</span>
              </p>
              {todayForecast && (
                <p className="text-xs font-mono text-white/80 tabular-nums drop-shadow-[0_1px_6px_rgba(0,0,0,0.55)]">
                  H: {todayForecast.tempMax} <span aria-hidden="true" className="text-white/45 mx-0.5">·</span> L: {todayForecast.tempMin}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* WIND & HUMIDITY PRIMARY METRICS ROW */}
      <div className="grid grid-cols-2 gap-3 text-xs font-mono bg-zinc-950 p-3.5 rounded-xl border border-zinc-900">
        <div className="flex items-center justify-between">
          <span className="text-zinc-500 uppercase">Wind:</span>
          <span className="text-zinc-100 font-bold tabular-nums">{activeMetrics.wind}</span>
        </div>
        <div className="flex items-center justify-between border-l border-zinc-900 pl-3">
          <span className="text-zinc-500 uppercase">Humidity:</span>
          <span className="text-zinc-100 font-bold tabular-nums">{activeMetrics.humidity}</span>
        </div>
      </div>

      {/* TOURING CONDITIONS ROW: FEELS LIKE, PRECIP (%), LOAD-IN / LOAD-OUT WINDOW */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 text-xs font-mono bg-zinc-950/90 p-3.5 rounded-xl border border-zinc-900">
        <div className="sm:col-span-3 flex sm:flex-col justify-between sm:justify-center bg-black/50 border border-zinc-900 rounded-lg px-3 py-2">
          <span className="text-[9px] text-zinc-500 uppercase tracking-wider font-bold">Feels Like</span>
          <span className="text-sm text-zinc-100 font-bold tabular-nums mt-0.5">
            {activeMetrics.feelsLike}
          </span>
        </div>

        <div className="sm:col-span-3 flex sm:flex-col justify-between sm:justify-center bg-black/50 border border-zinc-900 rounded-lg px-3 py-2">
          <span className="text-[9px] text-zinc-500 uppercase tracking-wider font-bold">Precip (%)</span>
          <span
            className={`text-sm font-bold tabular-nums mt-0.5 ${
              activeMetrics.precipChance >= 45 ? 'text-sky-400' : 'text-zinc-100'
            }`}
          >
            💧 {activeMetrics.precipChance}%
          </span>
        </div>

        <div className="sm:col-span-6 flex flex-col justify-center bg-black/50 border border-zinc-900 rounded-lg px-3 py-2 space-y-1">
          <span className="text-[9px] text-zinc-500 uppercase tracking-wider font-bold">
            Load-In / Load-Out Window
          </span>
          <div
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[10px] font-mono font-bold w-fit ${loadInWindowStatus.tone}`}
          >
            {loadInWindowStatus.isAlert ? (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="truncate">{loadInWindowStatus.label}</span>
          </div>
        </div>
      </div>

      {/* 3-DAY EXTENDED FORECAST CARDS WITH PRECIPITATION PROBABILITY */}
      <div className="pt-1">
        <div className="flex items-center justify-between mb-3">
          <h4 className="text-[10px] font-mono text-zinc-500 uppercase tracking-widest font-black">
            3-Day Extended Forecast
          </h4>
          {selectedShow && (
            <span className="text-[10px] font-mono text-emerald-400">
              {buildStopCityState(selectedShow)}
            </span>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
          {activeMetrics.forecast.map((day, fIdx) => {
            let dayIcon = <CloudSun className="w-5 h-5 text-teal-400 mx-auto" />;
            if (day.iconType === 'clear') {
              dayIcon = <Sun className="w-5 h-5 text-amber-400 mx-auto" />;
            } else if (day.iconType === 'rain' || day.iconType === 'drizzle') {
              dayIcon = <CloudRain className="w-5 h-5 text-sky-400 mx-auto" />;
            } else if (day.iconType === 'snow') {
              dayIcon = <CloudSnow className="w-5 h-5 text-cyan-200 mx-auto" />;
            } else if (day.iconType === 'thunder') {
              dayIcon = <CloudLightning className="w-5 h-5 text-amber-400 mx-auto" />;
            } else if (day.iconType === 'fog') {
              dayIcon = <Cloud className="w-5 h-5 text-zinc-400 mx-auto" />;
            }

            const precipVal = typeof day.precipChance === 'number' ? day.precipChance : 0;

            return (
              <div
                key={`forecast-day-${fIdx}-${day.day}`}
                className="bg-zinc-950 rounded-xl p-3 border border-zinc-900 text-center flex flex-col items-center"
              >
                <span className="text-[11px] font-mono font-bold text-zinc-300 uppercase tracking-tight block truncate max-w-full">
                  {day.day}
                </span>
                <div className="my-2">{dayIcon}</div>
                <span className="text-sm font-mono text-zinc-100 font-extrabold block tabular-nums">
                  {day.tempMax}
                </span>
                <span className="text-[10px] font-mono text-zinc-500 block tabular-nums">
                  {day.tempMin}
                </span>
                <span
                  className={`mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-black/60 border border-zinc-800/90 text-[10px] font-mono font-bold tabular-nums ${
                    precipVal >= 45 ? 'text-sky-300' : 'text-zinc-400'
                  }`}
                >
                  💧 {precipVal}%
                </span>
                <span className="text-[10px] text-zinc-400 truncate block mt-1.5 font-sans max-w-full">
                  {day.condition}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* SMART ROUTE WEATHER DISRUPTION ALERTS */}
      {typeof getShowWeatherAndWarnings === 'function' &&
        (() => {
          const baseShows = Array.isArray(sortedShows) ? sortedShows : shows;
          const showsWithAlerts = baseShows
            .map((show) => ({
              show,
              weather: getShowWeatherAndWarnings(show),
            }))
            .filter((item) => item.weather?.warnings?.length > 0);

          return (
            <div className="pt-4 border-t border-zinc-900 mt-4 space-y-3">
              <h4 className="text-[10px] font-mono text-zinc-500 uppercase tracking-widest font-black flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                <span>Smart Route Weather Disruption Alerts ({showsWithAlerts.length})</span>
              </h4>
              {showsWithAlerts.length > 0 ? (
                <div className="space-y-2.5 max-h-[220px] overflow-y-auto pr-1">
                  {showsWithAlerts.map(({ show, weather }, idx) => (
                    <div
                      key={`weather-alert-show-${show.id || 'show'}-${idx}`}
                      className="bg-zinc-950/40 border border-zinc-800/80 rounded-xl p-3 space-y-2 text-left font-sans text-xs"
                    >
                      <div className="flex justify-between items-start border-b border-zinc-900 pb-1.5">
                        <div>
                          <span className="text-[11px] font-bold text-zinc-100 block">
                            {show.festival_name || show.name}
                          </span>
                          <span className="text-[9px] font-mono text-zinc-500">
                            {show.city || 'Unknown Location'} • {formatPillDate(show)}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] font-mono font-black text-emerald-400 tabular-nums">
                            {formatTempDisplay(weather.temp, isMetric)}
                          </span>
                          <span className="text-[8.5px] font-mono text-zinc-500 block leading-tight">
                            {weather.conditions}
                          </span>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        {weather.warnings.map((warn, wIdx) => (
                          <div
                            key={`weather-warn-${show.id || idx}-${wIdx}`}
                            className={`p-2 rounded-lg border text-[9.5px] leading-relaxed flex items-start gap-1.5 ${warn.color}`}
                          >
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-inherit" />
                            <div>
                              <p className="font-bold tracking-wide uppercase text-[9.5px]">
                                {warn.title}
                              </p>
                              <p className="opacity-90">{warn.description}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-4 text-center text-[10.5px] text-zinc-600 bg-zinc-950/20 rounded-xl border border-dashed border-zinc-900 font-mono">
                  All clear! No weather disruptions detected along current route stops.
                </div>
              )}
            </div>
          );
        })()}
    </div>
  );
}
