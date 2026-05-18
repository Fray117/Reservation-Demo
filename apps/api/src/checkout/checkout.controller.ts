import { Body, Controller, Post, UseGuards } from '@nestjs/common'
import { z } from 'zod'
import { AuthGuard } from '../auth/auth.guard'
import { CurrentUser } from '../auth/current-user.decorator'
import { ZodValidationPipe } from '../common/zod-validation.pipe'
import { CheckoutService } from './checkout.service'

const checkoutBodySchema = z.object({ seatId: z.string().min(1) })
type CheckoutBody = z.infer<typeof checkoutBodySchema>

@Controller('api/checkout')
export class CheckoutController {
	constructor(private readonly checkout: CheckoutService) {}

	@Post()
	@UseGuards(AuthGuard)
	create(
		@Body(new ZodValidationPipe(checkoutBodySchema)) body: CheckoutBody,
		@CurrentUser() user: { id: string },
	) {
		return this.checkout.createSession(body.seatId, user.id)
	}
}
