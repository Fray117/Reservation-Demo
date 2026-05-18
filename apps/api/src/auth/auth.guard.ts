import {
	CanActivate,
	ExecutionContext,
	Inject,
	Injectable,
	UnauthorizedException,
} from '@nestjs/common'
import { fromNodeHeaders } from 'better-auth/node'
import type { Request } from 'express'
import { AUTH } from './auth.tokens'
import type { Auth } from './auth.config'

type AuthedRequest = Request & {
	user?: Awaited<ReturnType<Auth['api']['getSession']>> extends infer S
		? S extends { user: infer U }
			? U
			: never
		: never
	session?: Awaited<ReturnType<Auth['api']['getSession']>> extends infer S
		? S extends { session: infer T }
			? T
			: never
		: never
}

@Injectable()
export class AuthGuard implements CanActivate {
	constructor(@Inject(AUTH) private readonly auth: Auth) {}

	async canActivate(ctx: ExecutionContext): Promise<boolean> {
		const req = ctx.switchToHttp().getRequest<AuthedRequest>()
		const session = await this.auth.api.getSession({
			headers: fromNodeHeaders(req.headers),
		})

		if (!session) throw new UnauthorizedException()

		req.user = session.user
		req.session = session.session
		return true
	}
}
