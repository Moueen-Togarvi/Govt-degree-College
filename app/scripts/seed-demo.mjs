/**
 * seed-demo.mjs — Prepares the accounts behind the one-click demo buttons on /portal.
 *
 * Runs on every Vercel build and only acts when DEMO_PASSWORD is set. It only adds
 * what is missing: it never drops a table and never changes an existing account.
 */
import { readFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { neon } from '@neondatabase/serverless';
import { createServer } from 'vite';

const { DATABASE_URL, DEMO_PASSWORD, JWT_SECRET = 'fallback-secret' } = process.env;

const accounts = [
	['Super Admin', 'admin@gpgc.edu.pk', 'super_admin'],
	['CS Coordinator', 'coordinator@gpgc.edu.pk', 'coordinator'],
	['Dr. Aisha (Faculty)', 'faculty@gpgc.edu.pk', 'faculty'],
	['Muhammad Ali (Student)', 'student@gpgc.edu.pk', 'student']
];

// New accounts get a random password. The demo password is checked at login, so
// removing DEMO_PASSWORD closes them again.
function randomPasswordHash() {
	const salt = randomBytes(16).toString('hex');
	const password = randomBytes(24).toString('hex');
	const hash = createHash('sha256').update(`${salt}:${password}:${JWT_SECRET}`).digest('hex');
	return `${salt}:${hash}`;
}

async function applySchema(sql) {
	const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8')
		.replace(/INSERT INTO users[\s\S]*?ON CONFLICT \(email\) DO NOTHING;/, '')
		.replace(/--.*$/gm, '');

	// Tables made by the older content setup lack these columns, and the indexes in
	// schema.sql need them.
	const upgrades = [
		'ALTER TABLE departments ADD COLUMN IF NOT EXISTS description TEXT',
		'ALTER TABLE departments ADD COLUMN IF NOT EXISTS coordinator_id INTEGER REFERENCES users(id) ON DELETE SET NULL',
		'ALTER TABLE announcements ADD COLUMN IF NOT EXISTS date TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP',
		...['announcements', 'notice_board_items', 'events'].flatMap((table) => [
			`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS department_id INTEGER REFERENCES departments(id) ON DELETE CASCADE`,
			`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS created_by INTEGER REFERENCES users(id) ON DELETE SET NULL`
		])
	];
	const statements = schema
		.split(';')
		.map((statement) => statement.trim())
		.filter(Boolean);
	const isIndex = (statement) => /^CREATE INDEX/i.test(statement);

	for (const statement of [
		...statements.filter((s) => !isIndex(s)),
		...upgrades,
		...statements.filter(isIndex)
	]) {
		await sql.query(statement);
	}
}

// Fills the public pages (news, events, departments, faculty) of an empty database by
// running the site's own content setup, which skips every table that already has rows.
async function seedPublicContent(sql) {
	const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
	try {
		const { initializeDatabase } = await vite.ssrLoadModule('/src/lib/server/database/setup.ts');
		const { seeded } = await initializeDatabase({ db: sql });
		console.log('[demo] public content added:', JSON.stringify(seeded));
	} finally {
		await vite.close();
	}
}

async function seedAcademicData(sql, ids) {
	const [enrolled] = await sql`
		SELECT 1 FROM enrollments e
		JOIN student_profiles s ON s.id = e.student_id
		WHERE s.user_id = ${ids.student} LIMIT 1`;
	if (enrolled) return false;

	await sql`
		INSERT INTO departments (name, slug, urdu_name, description, coordinator_id)
		VALUES ('Computer Science', 'computer-science', 'شعبہ کمپیوٹر سائنس',
			'Department of Computer Science & Information Technology', ${ids.coordinator})
		ON CONFLICT (slug) DO NOTHING`;
	await sql`
		UPDATE departments SET coordinator_id = ${ids.coordinator}
		WHERE slug = 'computer-science' AND coordinator_id IS NULL`;
	const [department] = await sql`SELECT id FROM departments WHERE slug = 'computer-science'`;

	await sql`
		INSERT INTO faculty_profiles (user_id, department_id, designation, phone, office_hours, is_hod, education)
		VALUES (${ids.faculty}, ${department.id}, 'Assistant Professor', '03000000000',
			'Mon-Wed 10:00 AM - 12:00 PM', FALSE, 'Ph.D. in Computer Science')
		ON CONFLICT (user_id) DO NOTHING`;
	const [teacher] = await sql`SELECT id FROM faculty_profiles WHERE user_id = ${ids.faculty}`;

	await sql`
		INSERT INTO student_profiles (user_id, department_id, roll_number, semester, session, father_name, phone, address)
		VALUES (${ids.student}, ${department.id}, 'CS-DEMO-101', 6, '2024-2028', 'Ahmad Khan', '03000000000', 'Bahawalnagar')
		ON CONFLICT (user_id) DO NOTHING`;
	const [student] = await sql`
		SELECT id, semester, session FROM student_profiles WHERE user_id = ${ids.student}`;

	const courses = [
		{
			code: 'CS-301',
			title: 'Web Engineering',
			credits: 4,
			marks: [16.5, 45, 4, 4.5, 'A', 3.7],
			slots: [
				['Lab 1', 'Monday', '09:00', '11:00', 'lab'],
				['Classroom 3', 'Wednesday', '09:00', '10:00', 'lecture']
			]
		},
		{
			code: 'CS-302',
			title: 'Artificial Intelligence',
			credits: 3,
			marks: [15, 40, 3.5, 4, 'B+', 3.3],
			slots: [
				['Classroom 3', 'Tuesday', '10:00', '11:30', 'lecture'],
				['Classroom 3', 'Thursday', '10:00', '11:30', 'lecture']
			]
		}
	];

	for (const course of courses) {
		await sql`
			INSERT INTO courses (code, title, credit_hours, department_id)
			VALUES (${course.code}, ${course.title}, ${course.credits}, ${department.id})
			ON CONFLICT (code, department_id) DO NOTHING`;
		const [offering] = await sql`
			INSERT INTO course_offerings (course_id, teacher_id, semester, session, department_id, is_active)
			SELECT id, ${teacher.id}, ${student.semester}, ${student.session}, ${department.id}, TRUE
			FROM courses WHERE code = ${course.code} AND department_id = ${department.id}
			RETURNING id`;
		await sql`
			INSERT INTO enrollments (student_id, course_offering_id)
			VALUES (${student.id}, ${offering.id})`;

		for (const [daysAgo, status] of [
			[3, 'present'],
			[2, 'present'],
			[1, 'absent']
		]) {
			await sql`
				INSERT INTO attendance (student_id, course_offering_id, date, status, marked_by)
				VALUES (${student.id}, ${offering.id}, CURRENT_DATE - ${daysAgo}::int, ${status}, ${teacher.id})`;
		}

		const [midterm, finals, quizzes, assignments, grade, points] = course.marks;
		await sql`
			INSERT INTO marks (student_id, course_offering_id, midterm, finals, quizzes, assignments, grade, gpa_points, is_published)
			VALUES (${student.id}, ${offering.id}, ${midterm}, ${finals}, ${quizzes}, ${assignments}, ${grade}, ${points}, TRUE)`;

		for (const [room, day, start, end, type] of course.slots) {
			await sql`
				INSERT INTO timetable (course_offering_id, room, day, start_time, end_time, class_type)
				VALUES (${offering.id}, ${room}, ${day}, ${start}, ${end}, ${type})`;
		}
	}

	await sql`
		INSERT INTO fee_records (student_id, semester, amount, status, challan_no, due_date, paid_date)
		VALUES (${student.id}, 5, 12500, 'paid', 'CH-DEMO-5', CURRENT_DATE - 180, CURRENT_DATE - 185),
			(${student.id}, 6, 12500, 'pending', 'CH-DEMO-6', CURRENT_DATE + 30, NULL)`;
	return true;
}

async function main() {
	if (!DEMO_PASSWORD || !DATABASE_URL) {
		console.log('[demo] DEMO_PASSWORD or DATABASE_URL is not set, nothing to do.');
		return;
	}

	const sql = neon(DATABASE_URL);
	await applySchema(sql);
	await seedPublicContent(sql);

	const ids = {};
	for (const [name, email, role] of accounts) {
		const created = await sql`
			INSERT INTO users (name, email, password_hash, role)
			VALUES (${name}, ${email}, ${randomPasswordHash()}, ${role})
			ON CONFLICT (email) DO NOTHING RETURNING id`;
		const [user] = await sql`SELECT id, role, is_active FROM users WHERE email = ${email}`;
		if (user.role !== role || !user.is_active) {
			throw new Error(`${email} exists but is not an active ${role}`);
		}
		ids[role] = user.id;
		console.log(`[demo] ${role}: ${created.length ? 'created' : 'already there'}`);
	}

	const seeded = await seedAcademicData(sql, ids);
	console.log(`[demo] sample classes: ${seeded ? 'added' : 'already there'}`);
}

// A demo problem must not stop the site from deploying.
main().catch((error) => console.error('[demo] Could not prepare demo accounts:', error.message));
