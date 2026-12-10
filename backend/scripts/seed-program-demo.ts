import 'dotenv/config';
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcrypt';

/**
 * A small school of its own, on a local database, to try the day's program: a director, a teacher
 * with one class of 2–4 year-olds, a parent of two of its children. Nothing else is touched; a
 * second run does nothing.
 *
 * Usage: `npx tsx scripts/seed-program-demo.ts` (uses DATABASE_URL).
 * Accounts (password `<role>123`, as the main seed; SEED_PASSWORD to choose it):
 *   directrice@programme.test · educatrice@programme.test · parent@programme.test
 */
async function main() {
  const prisma = new PrismaClient({ adapter: new PrismaPg(new Pool({ connectionString: process.env.DATABASE_URL })) });
  try {
    if (await prisma.user.findFirst({ where: { email: 'directrice@programme.test' } })) {
      console.log('Already there.');
      return;
    }
    const password = (role: string) => bcrypt.hash(process.env.SEED_PASSWORD ?? `${role}123`, 10);
    const now = new Date();
    const startYear = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1;
    const monthsAgo = (m: number) => new Date(Date.UTC(now.getFullYear(), now.getMonth() - m, 10));

    await prisma.$transaction(async (tx) => {
      const school = await tx.school.create({ data: { name: 'Crèche Les Étoiles (test programme)', schoolType: 'kindergarten', address: 'Alger', wilaya: 'Alger', contactEmail: 'contact@programme.test', contactPhone: '+213 000 00 00 00', isActive: true } });
      await tx.branch.create({ data: { schoolId: school.id, name: school.name, isActive: true } });
      await tx.user.create({
        data: { schoolId: school.id, firstName: 'Salima', lastName: 'Test', email: 'directrice@programme.test', passwordHash: await password('admin'), role: 'admin', preferredLanguage: 'fr' },
      });
      const teacher = await tx.user.create({
        data: { schoolId: school.id, firstName: 'Amel', lastName: 'Test', email: 'educatrice@programme.test', passwordHash: await password('teacher'), role: 'teacher', preferredLanguage: 'fr' },
      });
      const parent = await tx.user.create({
        data: { schoolId: school.id, firstName: 'Karim', lastName: 'Test', email: 'parent@programme.test', passwordHash: await password('parent'), role: 'parent', preferredLanguage: 'fr' },
      });
      const year = await tx.academicYear.create({
        data: { schoolId: school.id, name: `${startYear}-${startYear + 1}`, startDate: new Date(`${startYear}-09-01`), endDate: new Date(`${startYear + 1}-06-30`), isActive: true },
      });
      const classroom = await tx.classroom.create({
        data: { schoolId: school.id, academicYearId: year.id, teacherUserId: teacher.id, name: 'Les Lucioles', capacity: 15, level: '2-4 ans' },
      });
      const kids: [string, string, number][] = [
        ['Lina', 'female', 26],
        ['Yanis', 'male', 31],
        ['Sara', 'female', 38],
        ['Ilyes', 'male', 44],
      ];
      const children = [];
      for (const [firstName, gender, months] of kids) {
        const child = await tx.child.create({
          data: {
            schoolId: school.id,
            academicYearId: year.id,
            firstName,
            lastName: 'Test',
            dateOfBirth: monthsAgo(months),
            gender: gender as 'male' | 'female',
            enrollmentDate: new Date(`${startYear}-09-01`),
            learnerType: 'child',
          },
        });
        await tx.classroomEnrollment.create({ data: { childId: child.id, classroomId: classroom.id } });
        children.push(child);
      }
      await tx.parentChildLink.createMany({
        data: children.slice(0, 2).map((c) => ({ childId: c.id, parentUserId: parent.id, relationship: 'father', isPrimary: true })),
      });
    });
    console.log('Test school for the day program created.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
