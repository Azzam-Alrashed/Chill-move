/** data: URI for a base64 frame. Sniffs the bytes so PNG frames (mock bridge) and JPEG frames (spec) both render. */
export const frameUri = (b64: string) => `data:${b64.startsWith('iVBORw0KGgo') ? 'image/png' : 'image/jpeg'};base64,${b64}`;
