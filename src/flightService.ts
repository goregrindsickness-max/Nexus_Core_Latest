import { authFetch } from './utils/apiConfig';

export async function fetchLiveFlightData(flightNumber: string, dateStr: string) {
  // Clean the flight number
  const cleanFlight = flightNumber.replace(/\s+/g, '').toUpperCase();

  try {
    const query = new URLSearchParams({
      flightNumber: cleanFlight,
      date: dateStr,
    });
    const response = await authFetch(`/api/flights/search?${query.toString()}`, {
      method: 'GET',
    });

    if (!response.ok) {
      throw new Error(`Flight lookup proxy status: ${response.status}`);
    }

    const payload = await response.json();
    const flight = payload?.flight;
    if (!flight) {
      throw new Error('No flight data returned from server proxy.');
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
      isSimulated: false,
    };
  } catch (error: any) {
    console.warn(`[FlightSync] Live flight lookup unavailable (${error.message || error}). Using deterministic schedule fallback.`);
    
    // DETERMINISTIC SIMULATOR ENGINE (Allows keyless flight syncing that feels incredibly real)
    // Carrier Prefix code map
    const carrierMap: Record<string, string> = {
      'AA': 'American Airlines',
      'UA': 'United Airlines',
      'DL': 'Delta Air Lines',
      'WN': 'Southwest Airlines',
      'B6': 'JetBlue Airways',
      'AS': 'Alaska Airlines',
      'AC': 'Air Canada',
      'BA': 'British Airways',
      'LH': 'Lufthansa',
      'AF': 'Air France',
      'FR': 'Ryanair',
      'EZY': 'EasyJet',
      'EZ': 'EasyJet',
      'QF': 'Qantas',
      'SQ': 'Singapore Airlines',
      'EK': 'Emirates',
      'NK': 'Spirit Airlines',
      'F9': 'Frontier Airlines',
      'HA': 'Hawaiian Airlines'
    };

    // Extract carrier letters and flight number digits
    const prefixMatch = cleanFlight.match(/^([A-Z]{1,3})([0-9]+)$/i);
    const carrierCode = prefixMatch ? prefixMatch[1] : 'UA';
    const flightDigits = prefixMatch ? parseInt(prefixMatch[2], 10) : 101;
    
    const airlineName = carrierMap[carrierCode] || `${carrierCode} Air`;

    // High quality deterministic selection using cleanFlight characters code sum
    let hash = 0;
    for (let i = 0; i < cleanFlight.length; i++) {
      hash += cleanFlight.charCodeAt(i);
    }

    const hubs = ['ORD', 'LAX', 'JFK', 'SFO', 'MIA', 'LHR', 'HND', 'CDG', 'DFW', 'DEN', 'ATL', 'SEA', 'BOS', 'LAS', 'YYZ', 'DXB', 'SIN', 'AMS', 'SYD'];
    
    // Select source and destination deterministically
    const depIndex = hash % hubs.length;
    const arrIndex = (hash + 7) % hubs.length;
    const departureAirport = hubs[depIndex];
    const arrivalAirport = hubs[arrIndex];

    // Formulate departure & landing timeline
    const depHour24 = (hash % 14) + 6; // ranges between 06:00 to 20:59 local
    const depMinute = (hash * 3) % 60;
    const durationMinutes = (hash % 120) + 90; // ranges between 90 to 210 minutes (1.5h to 3.5h duration)

    // Format departure local dates and string times
    const dDate = new Date(`${dateStr}T${String(depHour24).padStart(2, '0')}:${String(depMinute).padStart(2, '0')}:00`);
    const aDate = new Date(dDate.getTime() + durationMinutes * 60 * 1000);

    const departureTime = dDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const arrivalTime = aDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    // Deterministic gate/terminal mapping
    const termAlphabets = ['A', 'B', 'C', 'M', 'T', '1', '2', '3', 'E'];
    const departureTerminal = termAlphabets[hash % termAlphabets.length];
    const arrivalTerminal = termAlphabets[(hash + 3) % termAlphabets.length];
    
    const departureGate = `${termAlphabets[hash % 3]}${(hash % 28) + 1}`;
    const arrivalGate = `${termAlphabets[(hash + 4) % 3]}${((hash * 2) % 24) + 1}`;

    // Decide flight status based on departure date + current date comparisons
    let status: 'Scheduled' | 'Boarding' | 'In Transit' | 'Landed' | 'Delayed' = 'Scheduled';
    const now = new Date();
    
    if (dDate.toDateString() === now.toDateString()) {
      const departureTimeMs = dDate.getTime();
      const arrivalTimeMs = aDate.getTime();
      const nowMs = now.getTime();

      if (nowMs < departureTimeMs - 45 * 60 * 1000) {
        status = 'Scheduled';
      } else if (nowMs < departureTimeMs) {
        status = 'Boarding';
      } else if (nowMs >= departureTimeMs && nowMs < arrivalTimeMs) {
        status = 'In Transit';
      } else {
        status = 'Landed';
      }
    } else if (dDate.getTime() < now.getTime()) {
      status = 'Landed';
    } else {
      status = 'Scheduled';
    }

    // Slightly simulate potential random delayed states for odd combinations to keep it immersive
    if (status === 'Scheduled' && (hash % 11 === 0)) {
      status = 'Delayed';
    }

    return {
      airline: airlineName,
      departureAirport,
      arrivalAirport,
      departureTime,
      arrivalTime,
      departureTerminal,
      departureGate,
      arrivalTerminal,
      arrivalGate,
      status,
      rawArrTime: aDate.toISOString(),
      isSimulated: true
    };
  }
}
