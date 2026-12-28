import { fallbackFacultyDepartments } from '$lib/content/faculty-fallback';
import { listFacultyDirectory } from '$lib/server/database/faculty';
import { logDatabaseLoadError } from '$lib/server/db';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	try {
		const directory = await listFacultyDirectory();

		// A department with no staff accounts yet keeps the listing that ships with the site.
		const departments = directory.map((department) =>
			department.staff.length > 0
				? department
				: (fallbackFacultyDepartments.find((bundled) => bundled.id === department.id) ?? department)
		);

		return {
			departments,
			databaseConnected: true
		};
	} catch (error) {
		logDatabaseLoadError('Faculty page load', error);

		return {
			departments: fallbackFacultyDepartments,
			databaseConnected: false
		};
	}
};
