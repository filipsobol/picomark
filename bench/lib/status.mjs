import { readFileSync } from 'node:fs';

/** A memory field of /proc/self/status, such as `VmHWM` or `VmRSS`, in KiB. */
export function statusKiB(field) {
	// `process.resourceUsage().maxRSS` starts near the parent's RSS at spawn on Linux; this counts only this process.
	const match = readFileSync('/proc/self/status', 'utf8').match(new RegExp(`^${field}:\\s+(\\d+) kB$`, 'm'));

	if (!match) {
		throw new Error(`No ${field} in /proc/self/status`);
	}

	return Number(match[1]);
}
