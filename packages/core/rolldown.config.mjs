import { packageConfig } from '../../rolldown.base.mjs';

export default packageConfig(import.meta.dirname, {
	index: 'src/index.ts',
	lite: 'src/lite.ts',
	'html-mdast': 'src/html-mdast.ts',
	'html-lite': 'src/html-lite.ts',
	internal: 'src/internal.ts',
});
