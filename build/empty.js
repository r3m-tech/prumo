// html-validate imports "prompts" for its interactive `init` command, which Prumo never runs.
// The build replaces it with this empty module, so its code (and a ReDoS-prone date regex)
// stays out of dist/.
export default undefined;
