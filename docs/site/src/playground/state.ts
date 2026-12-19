import type { Request } from './messages.ts';

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function controlsOf(form: HTMLFormElement): Control[] {
	return [...form.querySelectorAll<Control>('[name]')];
}

const isCheckbox = (control: Control): control is HTMLInputElement => control.type === 'checkbox';
const isRadio = (control: Control): control is HTMLInputElement => control.type === 'radio';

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
			if (control.checked !== control.defaultChecked) {
				params.set(control.name, control.checked ? '1' : '0');
			}
		} else if (isRadio(control)) {
			if (control.checked) {
				params.set(control.name, control.value);
			}
		} else if (!('option' in control.dataset) || (control as HTMLSelectElement).selectedIndex > 0) {
			params.set(control.name, control.value);
		}
	});

	return params;
}

export function readControls(form: HTMLFormElement): Request {
	const data = Object.fromEntries(new FormData(form)) as Pick<Request, 'version' | 'from' | 'output' | 'input'>;
	const options = controlsOf(form)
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
		plugins: controlsOf(form)
			.filter((control) => 'plugin' in control.dataset && (control as HTMLInputElement).checked)
			.map((control) => control.name),
	};
}
