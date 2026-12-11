import { authFetch } from './utils/apiConfig';

export interface LiveFlightLookupResult {
  airline: string;
  departureAirport: string;
  arrivalAirport: string;
  departureTime: string;
  arrivalTime: string;
  departureTerminal: string;
  departureGate: string;
  arrivalTerminal: string;
  arrivalGate: string;
  status: string;
  rawArrTime: string;
}

/**
 * Queries the server-side `/api/flights/search` lookup endpoint when configured.
 * Never fabricates random hub airports or simulated schedules.
 */
export async function fetchLiveFlightData(
  flightNumber: string,
  dateStr: string
): Promise<LiveFlightLookupResult> {
  const cleanFlight = flightNumber.replace(/\s+/g, '').toUpperCase();
  if (!cleanFlight) {
    throw new Error('Enter a valid flight number (e.g. UA542) before syncing.');
  }

  const query = new URLSearchParams({
    flightNumber: cleanFlight,
    date: dateStr,
  });

  const response = await authFetch(`/api/flights/search?${query.toString()}`, {
    method: 'GET',
  });

  if (!response.ok) {
    throw new Error('Live flight feed not configured for this route — enter flight details below.');
  }

  const payload = await response.json();
  const flight = payload?.flight;
  if (!flight) {
    throw new Error('No live telemetry returned for that flight number — enter itinerary details below.');
  }

  const depTime = flight.depTime || '';
  const arrTime = flight.arrTime || '';

  return {
    airline: flight.airline || '',
    departureAirport: flight.departureAirport || '',
    arrivalAirport: flight.arrivalAirport || '',
    departureTime: depTime
      ? new Date(depTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : '',
    arrivalTime: arrTime
      ? new Date(arrTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : '',
    departureTerminal: flight.departureTerminal || '',
    departureGate: flight.departureGate || '',
    arrivalTerminal: flight.arrivalTerminal || '',
    arrivalGate: flight.arrivalGate || '',
    status: flight.status || 'Scheduled',
    rawArrTime: arrTime,
  };
}
