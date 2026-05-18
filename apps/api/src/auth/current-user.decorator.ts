import { createParamDecorator, ExecutionContext } from '@nestjs/common'
import type { Request } from 'express'

export const CurrentUser = createParamDecorator(
	(_data: unknown, ctx: ExecutionContext) => {
		const req = ctx
			.switchToHttp()
			.getRequest<Request & { user?: { id: string; email: string } }>()
		return req.user
	},
)
