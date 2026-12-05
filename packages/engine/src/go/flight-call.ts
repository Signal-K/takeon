/** Synchronous requests to the isolated flight-only Go runtime. */
export type FlightCoreTransport = (request: string) => string;

export function flightCoreCall<T>(op: string, args: Record<string, unknown> = {}): T {
  const globals = globalThis as typeof globalThis & {
    takeonCore?: FlightCoreTransport;
    takeonFlightCore?: FlightCoreTransport;
  };
  const transport = globals.takeonFlightCore ?? globals.takeonCore;
  if (!transport) {
    throw new Error('takeon-flight: load the flight Go runtime before using this feature');
  }
  const response = JSON.parse(transport(JSON.stringify({ ...args, op }))) as {
    ok: boolean;
    value?: T;
    error?: string;
  };
  if (!response.ok) throw new Error(`takeon-flight ${op}: ${response.error ?? 'request failed'}`);
  return response.value as T;
}
