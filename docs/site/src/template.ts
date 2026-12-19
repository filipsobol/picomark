export function escapeHtml(text: string): string {
	return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
}

/** Fills a template. As in Mustache, `{{name}}` is escaped and `{{{name}}}` is inserted as it is. */
export function fill(template: string, values: Record<string, string>): string {
	return template.replace(/\{\{(\{?)(\w+)\}\}\}?/g, (_, raw: string, name: string) => {
		if (!(name in values)) {
			throw new Error(`No value for ${name} in the template`);
		}

		return raw ? values[name] : escapeHtml(values[name]);
	});
}
