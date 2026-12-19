import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const theme = createHash('sha256')
	.update(readFileSync(new URL('theme.js', import.meta.url)))
	.digest('base64');

/** Sent with every file, so also with the playground's worker, which doesn't inherit the policy of its page. */
export const HEADERS: Record<string, string> = {
	'Content-Security-Policy': [
		"default-src 'none'",
		`script-src 'self' 'sha256-${theme}'`,
		// Shiki, and Markdown shown in the playground, use `style` attributes.
		"style-src 'self' 'unsafe-inline'",
		"img-src 'self' data:",
		"font-src 'self'",
		"worker-src 'self'",
		"frame-src 'none'",
		"base-uri 'none'",
		"form-action 'none'",
		"frame-ancestors 'none'",
	].join('; '),
	'Cross-Origin-Opener-Policy': 'same-origin',
	'Referrer-Policy': 'no-referrer',
	'X-Content-Type-Options': 'nosniff',
	'X-DNS-Prefetch-Control': 'off',
};
