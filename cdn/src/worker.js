import helpSdkBundle from '../../dist/help-sdk.iife.js'
import demoHtml from '../../demo/index.html'

const SDK_VERSION = '0.1.0'

const BASE_CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Cross-Origin-Resource-Policy': 'cross-origin',
  'X-Content-Type-Options': 'nosniff',
  'X-TraceSource-SDK-Version': SDK_VERSION,
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: BASE_CORS })
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405, headers: BASE_CORS })
    }

    const url = new URL(request.url)
    const path = url.pathname.replace(/\/+$/, '') || '/'

    if (path === '/health') {
      return new Response(
        JSON.stringify({ ok: true, version: SDK_VERSION, endpoints: ['/help-sdk.js', `/v${SDK_VERSION}/help-sdk.js`, '/demo'] }),
        {
          status: 200,
          headers: {
            ...BASE_CORS,
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        },
      )
    }

    if (path === '/help-sdk.js' || path === '/help-sdk.iife.js') {
      return new Response(request.method === 'HEAD' ? null : helpSdkBundle, {
        status: 200,
        headers: {
          ...BASE_CORS,
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'public, max-age=300, stale-while-revalidate=86400',
        },
      })
    }

    if (path === `/v${SDK_VERSION}/help-sdk.js` || path === `/v${SDK_VERSION}/help-sdk.iife.js`) {
      return new Response(request.method === 'HEAD' ? null : helpSdkBundle, {
        status: 200,
        headers: {
          ...BASE_CORS,
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'public, max-age=31536000, immutable',
        },
      })
    }

    if (path === '/' || path === '/demo') {
      const liveDemo = demoHtml.replace('../dist/help-sdk.iife.js', '/help-sdk.js')
      return new Response(request.method === 'HEAD' ? null : liveDemo, {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'public, max-age=300',
          'X-Content-Type-Options': 'nosniff',
        },
      })
    }

    return new Response('Not Found', { status: 404, headers: BASE_CORS })
  },
}
