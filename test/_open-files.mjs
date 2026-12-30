// How many files this process has open (macOS and Linux), to show that nothing is left open.
import { readdirSync } from 'node:fs';

export const openFiles = () => readdirSync('/dev/fd').length;
