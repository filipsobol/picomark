const MAX_DESCRIBED_LENGTH = 100;

/** A short description of a value for error messages, never the whole of an object. */
export function describe(value: unknown): string {
	if (typeof value === 'string') {
		return value.length > MAX_DESCRIBED_LENGTH
			? JSON.stringify(value.slice(0, MAX_DESCRIBED_LENGTH)) + '…'
			: JSON.stringify(value);
	}

	if (typeof value === 'function') {
		return 'a function';
	}

	if (value === null || typeof value !== 'object') {
		return String(value);
	}

	return Array.isArray(value) ? 'an array' : 'an object';
}
