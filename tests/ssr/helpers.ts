import { expect } from 'vitest'
import {
  UNKNOWN_PATHS_PATH,
  XRPC_LOG_PATH,
  type XrpcRequest,
} from './mock-upstream'

export function headersFor(identity: 'a' | 'b' | null): Record<string, string> {
  return identity === null ? {} : { Cookie: `coves_session=${identity}` }
}

/** Kit inlines load data into scripts; only assert content the reader sees. */
export function renderedMarkup(html: string): string {
  return html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
}

export async function resetUpstreamLogs(
  mockUpstreamUrl: string,
): Promise<void> {
  const [xrpc, unknown] = await Promise.all([
    fetch(`${mockUpstreamUrl}${XRPC_LOG_PATH}`, { method: 'DELETE' }),
    fetch(`${mockUpstreamUrl}${UNKNOWN_PATHS_PATH}`, { method: 'DELETE' }),
  ])
  expect([xrpc.status, unknown.status]).toEqual([200, 200])
}

export async function readXrpcLog(
  mockUpstreamUrl: string,
): Promise<XrpcRequest[]> {
  const res = await fetch(`${mockUpstreamUrl}${XRPC_LOG_PATH}`)
  expect(res.status).toBe(200)
  const body = (await res.json()) as { requests: XrpcRequest[] }
  return body.requests
}
