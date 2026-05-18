import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

async function main() {
	const labels = ['A1', 'A2', 'A3']
	for (const label of labels) {
		await prisma.seat.upsert({
			where: { label },
			update: {},
			create: { label },
		})
	}
	// Raw CHECK constraint (Case #19). Idempotent: drop if exists, then add.
	await prisma.$executeRawUnsafe(
		`ALTER TABLE "Seat" DROP CONSTRAINT IF EXISTS seat_pending_held`,
	)
	await prisma.$executeRawUnsafe(
		`ALTER TABLE "Seat" ADD CONSTRAINT seat_pending_held CHECK (status <> 'pending' OR "heldUntil" IS NOT NULL)`,
	)
	console.log('Seeded 3 seats + CHECK constraint.')
}

main()
	.then(() => prisma.$disconnect())
	.catch(async (e) => {
		console.error(e)
		await prisma.$disconnect()
		process.exit(1)
	})
