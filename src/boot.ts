// The table page loads the sandbox when a fixture is named, otherwise the encounter.
if (new URLSearchParams(location.search).has('fixture')) void import('./debug/zoo-table');
else void import('./main');
