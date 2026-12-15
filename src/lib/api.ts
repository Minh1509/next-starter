export const apiBaseUrl =
  process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/+$/, "") ||
  "http://localhost:3600/api";

export type ApiHealthResponse = {
  status: "ok";
  service: string;
  timestamp: string;
};

function isApiHealthResponse(payload: unknown): payload is ApiHealthResponse {
  return (
    typeof payload === "object" &&
    payload !== null &&
    "status" in payload &&
    payload.status === "ok" &&
    "service" in payload &&
    typeof payload.service === "string" &&
    "timestamp" in payload &&
    typeof payload.timestamp === "string"
  );
}

export async function fetchApiHealth(signal?: AbortSignal) {
  const response = await fetch(`${apiBaseUrl}/health`, { signal });
  let payload: unknown;

  try {
    payload = await response.json();
  } catch {
    throw new Error("Nest API trả về phản hồi trạng thái không hợp lệ.");
  }

  if (!response.ok) {
    throw new Error(`Nest API không sẵn sàng (mã ${response.status}).`);
  }

  if (!isApiHealthResponse(payload)) {
    throw new Error("Nest API trả về trạng thái không hợp lệ.");
  }

  return payload;
}
