import {
	ArgumentMetadata,
	BadRequestException,
	PipeTransform,
} from '@nestjs/common'
import type { ZodSchema } from 'zod'

// No @Injectable() — always instantiated manually: @UsePipes(new ZodValidationPipe(schema))
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
	constructor(private readonly schema: ZodSchema<T>) {}

	// eslint-disable-next-line @typescript-eslint/no-unused-vars
	transform(value: unknown, _meta: ArgumentMetadata): T {
		const result = this.schema.safeParse(value)
		if (!result.success) {
			throw new BadRequestException({
				message: 'Validation failed',
				issues: result.error.issues,
			})
		}
		return result.data
	}
}
