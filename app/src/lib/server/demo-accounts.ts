import { timingSafeEqual } from 'node:crypto';
import { env } from '$env/dynamic/private';

/**
 * One-click demo sign-in. While DEMO_PASSWORD is set, these accounts also accept it.
 * Their own passwords keep working and are never changed. Unset it to turn this off.
 */
const DEMO_ACCOUNTS = [
	{ label: 'Super Admin', email: 'admin@gpgc.edu.pk' },
	{ label: 'Coordinator', email: 'coordinator@gpgc.edu.pk' },
	{ label: 'Faculty', email: 'faculty@gpgc.edu.pk' },
	{ label: 'Student', email: 'student@gpgc.edu.pk' }
];

export function getDemoLogin() {
	const password = env.DEMO_PASSWORD;
	return password ? { password, accounts: DEMO_ACCOUNTS } : null;
}

export function isDemoAccount(email?: string) {
	return DEMO_ACCOUNTS.some((account) => account.email === email);
}

export function isDemoLogin(email: string, password: string) {
	const demo = getDemoLogin();
	if (!demo || !isDemoAccount(email)) return false;

	const given = Buffer.from(password);
	const expected = Buffer.from(demo.password);
	return given.length === expected.length && timingSafeEqual(given, expected);
}
