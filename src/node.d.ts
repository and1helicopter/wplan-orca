// Just the Node APIs src/wplan.ts uses: the plugin ships no node_modules for @types/node.
declare class Buffer extends Uint8Array {
  static concat(list: readonly Uint8Array[]): Buffer
  toString(encoding?: string): string
}

declare module 'node:crypto' {
  export function randomUUID(): string
  export function randomBytes(size: number): Buffer
}

declare module 'node:tls' {
  export function getCACertificates(kind?: string): string[]
}

declare module 'node:https' {
  interface IncomingMessage {
    statusCode?: number
    headers: Record<string, string | string[] | undefined> & { 'set-cookie'?: string[] }
    on(event: 'data', listener: (chunk: Buffer) => void): this
    on(event: 'end', listener: () => void): this
  }
  interface ClientRequest {
    on(event: 'timeout', listener: () => void): this
    on(event: 'error', listener: (e: Error & { code?: string }) => void): this
    destroy(error?: Error): this
    write(data: string): boolean
    end(): this
  }
  export function request(
    url: string,
    options: { method: string; headers: Record<string, string>; ca?: string[]; timeout?: number },
    callback: (res: IncomingMessage) => void
  ): ClientRequest
}
