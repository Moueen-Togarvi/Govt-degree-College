import { fail, redirect } from '@sveltejs/kit';
import { login, createSession, getDefaultRedirect } from '$lib/server/auth';
import { getDemoLogin } from '$lib/server/demo-accounts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	// Already handled by hooks.server.ts, but extra safety
	if (locals.user) {
		redirect(303, getDefaultRedirect(locals.user.role));
	}
	return {
		reason: url.searchParams.get('reason'),
		next: url.searchParams.get('next') ?? '',
		demo: getDemoLogin()
	};
};

export const actions: Actions = {
	login: async ({ request, cookies }) => {
		const data = await request.formData();
		const email = (data.get('email') as string)?.trim() ?? '';
		const password = (data.get('password') as string) ?? '';
		const next = (data.get('next') as string) ?? '';

		if (!email || !password) {
			return fail(400, { error: 'Email and password are required.', email });
		}

		const result = await login(email, password);

		if ('error' in result) {
			return fail(401, { error: result.error, email });
		}

		await createSession(result.user.id, cookies);

		// Only follow same-site paths, never another website
		const safeNext = /^\/(?![\/\\])/.test(next) ? next : '';
		const destination = safeNext || getDefaultRedirect(result.user.role);
		redirect(303, destination);
	}
};
