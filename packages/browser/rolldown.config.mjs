import { packageConfig } from '../../rolldown.base.mjs';

export default packageConfig(import.meta.dirname, {
	index: 'src/index.ts',
	lite: 'src/lite.ts',
	compat: 'src/compat.ts',
	html: 'src/html.ts',
	'html-lite': 'src/html-lite.ts',
});
