import { NestFactory } from '@nestjs/core'
import express from 'express'
import { AppModule } from './app.module'
import { AUTH } from './auth/auth.tokens'
import type { Auth } from './auth/auth.config'

async function bootstrap() {
	// Disable Nest's default body parser so we can control the order
	// (BetterAuth reads its own body; webhook needs raw Buffer).
	const app = await NestFactory.create(AppModule, { bodyParser: false })
	const expressApp = app.getHttpAdapter().getInstance() as typeof app

	// 1. BetterAuth handler — must run BEFORE any body-parser.
	//    ESM-only package: dynamic import required.
	const auth = app.get<Auth>(AUTH)
	const { toNodeHandler } = await import('better-auth/node')
	expressApp.use('/api/auth', toNodeHandler(auth))

	// 2. Raw body for Stripe webhook signature verification.
	expressApp.use(
		'/api/webhooks/stripe',
		express.raw({ type: 'application/json' }),
	)

	// 3. JSON parser for all other routes.
	expressApp.use(express.json())
	expressApp.use(express.urlencoded({ extended: true }))

	// CORS — same-origin in dev via Vite proxy, but explicit for curl/Stripe.
	app.enableCors({
		origin: process.env.WEB_ORIGIN ?? 'http://localhost:3000',
		credentials: true,
	})

	const port = process.env.PORT ?? 3001
	await app.listen(port)
	console.log(`API listening on http://localhost:${port}`)
}

void bootstrap()
