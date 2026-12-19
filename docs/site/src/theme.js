// Runs in the `<head>`, so that a chosen theme applies before anything shows. Without a choice, the theme is the system's.
{
	const { dataset } = document.documentElement;
	const systemDark = matchMedia('(prefers-color-scheme: dark)');

	addEventListener('click', ({ target }) => {
		if (!target.closest('#theme')) {
			return;
		}

		const system = systemDark.matches ? 'dark' : 'light';
		const theme = (dataset.theme ?? system) === 'dark' ? 'light' : 'dark';

		dataset.theme = theme;
		localStorage.setItem('theme', theme);
	});

	const saved = localStorage.getItem('theme');

	if (saved) {
		dataset.theme = saved;
	}
}
