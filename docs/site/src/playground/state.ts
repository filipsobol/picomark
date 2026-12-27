import type { Request } from './messages.ts';

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

// Plugin options whose control has another value than the plugin takes.
const CONVERT: Record<string, (value: string) => unknown> = {
	'headingIds.autolink': (behavior) => ({ behavior }),
	'toc.maxDepth': Number,
	'externalLinks.protocols': (value) => value.split(/\s+/).filter(Boolean),
};

function controlsOf(form: HTMLFormElement): Control[] {
	return [...form.querySelectorAll<Control>('[name]')];
}

const isCheckbox = (control: Control): control is HTMLInputElement => control.type === 'checkbox';
const isRadio = (control: Control): control is HTMLInputElement => control.type === 'radio';
const isText = (control: Control): control is HTMLInputElement => control.type === 'text';

function isDefault(control: Control): boolean {
	if (isCheckbox(control)) {
		return control.checked === control.defaultChecked;
	}

	return control instanceof HTMLSelectElement ? control.selectedIndex === 0 : control.value === control.defaultValue;
}

/**
 * Sets the form to the state in a link. Links are untrusted: only names and values that the form has are used, and the
 * input is only ever text.
 */
export function readParams(form: HTMLFormElement, params: URLSearchParams): void {
	form.reset();

	controlsOf(form).forEach((control) => {
		const value = params.get(control.name);

		if (value === null) {
			return;
		}

		if (isCheckbox(control)) {
			control.checked = value === '1';
		} else if (isRadio(control)) {
			control.checked ||= control.value === value;
		} else if (isText(control)) {
			// Browsers apply the limit only to typing.
			if (value.length <= control.maxLength) {
				control.value = value;
			}
		} else if (control instanceof HTMLTextAreaElement || [...control.options].some((o) => o.value === value)) {
			control.value = value;
		}
	});
}

/** The state of the form for a link, without the options that have their default value. */
export function writeParams(form: HTMLFormElement): URLSearchParams {
	const params = new URLSearchParams();

	controlsOf(form).forEach((control) => {
		if (isCheckbox(control)) {
			if (!isDefault(control)) {
				params.set(control.name, control.checked ? '1' : '0');
			}
		} else if (isRadio(control)) {
			if (control.checked) {
				params.set(control.name, control.value);
			}
		} else if (!('option' in control.dataset || 'pluginOption' in control.dataset) || !isDefault(control)) {
			params.set(control.name, control.value);
		}
	});

	return params;
}

// Without those that have their default value, so that the plugin's own default applies, which can differ by release.
function readPluginOptions(form: HTMLFormElement, plugin: string): Record<string, unknown> {
	const options = controlsOf(form)
		.filter((control) => control.name.startsWith(`${plugin}.`) && !isDefault(control))
		.map((control) => [
			control.name.slice(plugin.length + 1),
			isCheckbox(control) ? control.checked : (CONVERT[control.name]?.(control.value) ?? control.value),
		]);

	return Object.fromEntries(options);
}

/** What to run. Leaves out disabled controls, which keep their value for when the user picks a version that has them. */
export function readControls(form: HTMLFormElement): Request {
	const controls = controlsOf(form).filter((control) => !control.disabled);
	const data = Object.fromEntries(new FormData(form)) as Pick<Request, 'version' | 'from' | 'output' | 'input'>;
	const options = controls
		.filter((control) => 'option' in control.dataset)
		.map((control) => [control.name, isCheckbox(control) ? control.checked : control.value])
		.filter(([, value]) => value !== '');

	return {
		version: data.version,
		from: data.from,
		output: data.output,
		// Browsers send line breaks in forms as CRLF.
		input: (form.elements.namedItem('input') as HTMLTextAreaElement).value,
		options: Object.fromEntries(options),
		plugins: Object.fromEntries(
			controls
				.filter((control) => 'plugin' in control.dataset && (control as HTMLInputElement).checked)
				.map((control) => [control.name, readPluginOptions(form, control.name)]),
		),
	};
}
