/* eslint-disable @typescript-eslint/no-unsafe-argument */
/* eslint-disable @typescript-eslint/no-unsafe-return */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import { Test } from '@nestjs/testing'
import { Prisma } from '@prisma/client'
import { StripeWebhookService } from './stripe-webhook.service'
import { PrismaService } from '../prisma/prisma.service'
import { StripeClient } from '../checkout/stripe.client'

const makeEvent = (overrides: Partial<{ id: string; type: string }> = {}) => ({
	id: overrides.id ?? 'evt_test_001',
	type: overrides.type ?? 'checkout.session.completed',
	data: {
		object: {
			id: 'cs_test_123',
			payment_status: 'paid',
			payment_intent: 'pi_test_001',
			metadata: { seatId: 'seat-1', userId: 'user-1' },
		},
	},
})

const makeP2002 = () => {
	const err = new Prisma.PrismaClientKnownRequestError('Unique constraint', {
		code: 'P2002',
		clientVersion: '6.0.0',
		meta: { target: ['eventId'] },
	})
	return err
}

describe('StripeWebhookService — idempotency', () => {
	let service: StripeWebhookService
	let prismaMock: any
	let stripeClientMock: any

	beforeEach(async () => {
		prismaMock = {
			processedEvent: {
				create: jest.fn().mockResolvedValue({}),
			},
			reservation: {
				findUnique: jest.fn(),
				findFirst: jest.fn(),
				update: jest.fn(),
				upsert: jest.fn(),
			},
			$transaction: jest.fn(),
		}

		stripeClientMock = {
			stripe: {
				checkout: { sessions: { list: jest.fn() } },
				refunds: { create: jest.fn() },
			},
			webhookSecret: 'whsec_test',
		}

		const mod = await Test.createTestingModule({
			providers: [
				StripeWebhookService,
				{ provide: PrismaService, useValue: prismaMock },
				{ provide: StripeClient, useValue: stripeClientMock },
			],
		}).compile()

		service = mod.get(StripeWebhookService)
	})

	it('processes a new event and inserts into processed_events', async () => {
		// $transaction mock: simulate confirmOrHonor doing nothing (no seat)
		prismaMock.$transaction.mockImplementation((fn: any) => {
			const tx = {
				$queryRaw: jest.fn().mockResolvedValue([]), // no seat found
				reservation: { findUnique: jest.fn().mockResolvedValue(null) },
			}
			return fn(tx)
		})

		const event = makeEvent() as any
		await service.handle(event)

		expect(prismaMock.processedEvent.create).toHaveBeenCalledWith({
			data: {
				eventId: 'evt_test_001',
				type: 'checkout.session.completed',
			},
		})
	})

	it('returns without processing on duplicate event (P2002)', async () => {
		prismaMock.processedEvent.create.mockRejectedValue(makeP2002())

		const event = makeEvent() as any
		await service.handle(event)

		// $transaction must NOT be called — dedup returns early.
		expect(prismaMock.$transaction).not.toHaveBeenCalled()
	})

	it('same event id called twice — second call is a no-op', async () => {
		let callCount = 0
		prismaMock.processedEvent.create.mockImplementation(() => {
			callCount++
			if (callCount > 1) throw makeP2002()
			return {}
		})

		prismaMock.$transaction.mockImplementation((fn: any) => {
			const tx = {
				$queryRaw: jest.fn().mockResolvedValue([]),
				reservation: { findUnique: jest.fn().mockResolvedValue(null) },
			}
			return fn(tx)
		})

		const event = makeEvent() as any
		await service.handle(event)
		await service.handle(event)

		// $transaction called only once (first invocation).
		expect(prismaMock.$transaction).toHaveBeenCalledTimes(1)
	})

	it('re-throws unexpected DB errors (not P2002)', async () => {
		const networkErr = new Error('DB connection dropped')
		prismaMock.processedEvent.create.mockRejectedValue(networkErr)

		const event = makeEvent() as any
		await expect(service.handle(event)).rejects.toThrow(
			'DB connection dropped',
		)
	})
})
