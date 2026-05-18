// BetterAuth is ESM-only; this file is imported dynamically from auth.module.
// We re-export a builder so the same options are used by Nest DI and the CLI.
import type { PrismaClient } from '@prisma/client'

export async function buildAuth(prisma: PrismaClient) {
	const { betterAuth } = await import('better-auth')
	const { prismaAdapter } = await import('better-auth/adapters/prisma')
	return betterAuth({
		database: prismaAdapter(prisma, { provider: 'postgresql' }),
		emailAndPassword: {
			enabled: true,
			autoSignIn: true,
		},
		session: {
			expiresIn: 60 * 60 * 24 * 90, // 90 days
			updateAge: 60 * 60 * 24,
		},
		advanced: {
			cookiePrefix: 'reservations',
			defaultCookieAttributes: {
				httpOnly: true,
				sameSite: 'lax',
				secure: process.env.NODE_ENV === 'production',
			},
		},
		trustedOrigins: [process.env.WEB_ORIGIN ?? 'http://localhost:3000'],
	})
}

export type Auth = Awaited<ReturnType<typeof buildAuth>>
