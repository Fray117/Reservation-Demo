import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useState } from 'react'
import { authClient } from '#/lib/auth-client'

export const Route = createFileRoute('/signup')({ component: Signup })

const schema = z.object({
	name: z.string().min(1),
	email: z.email(),
	password: z.string().min(8),
})

type FormData = z.infer<typeof schema>

function Signup() {
	const navigate = useNavigate()
	const [error, setError] = useState<string | null>(null)

	const {
		register,
		handleSubmit,
		formState: { errors, isSubmitting },
	} = useForm<FormData>({ resolver: zodResolver(schema) })

	const onSubmit = async (data: FormData) => {
		setError(null)
		const result = await authClient.signUp.email({
			name: data.name,
			email: data.email,
			password: data.password,
		})
		if (result.error) {
			setError(result.error.message ?? 'Sign up failed')
		} else {
			await navigate({ to: '/seats' })
		}
	}

	return (
		<div className="flex flex-col items-center justify-center min-h-[calc(100vh-56px)]">
			<form
				onSubmit={handleSubmit(onSubmit)}
				className="flex flex-col gap-4 w-full max-w-sm px-4"
			>
				<h1 className="text-2xl font-bold text-neutral-900">
					Sign up
				</h1>

				{error && (
					<p className="text-sm text-red-600">{error}</p>
				)}

				<div className="flex flex-col gap-1">
					<label className="text-sm font-medium text-neutral-700">
						Name
					</label>
					<input
						type="text"
						{...register('name')}
						className="px-3 py-2 border border-neutral-300 bg-white text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-500"
					/>
					{errors.name && (
						<p className="text-xs text-red-600">
							{errors.name.message}
						</p>
					)}
				</div>

				<div className="flex flex-col gap-1">
					<label className="text-sm font-medium text-neutral-700">
						Email
					</label>
					<input
						type="email"
						{...register('email')}
						className="px-3 py-2 border border-neutral-300 bg-white text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-500"
					/>
					{errors.email && (
						<p className="text-xs text-red-600">
							{errors.email.message}
						</p>
					)}
				</div>

				<div className="flex flex-col gap-1">
					<label className="text-sm font-medium text-neutral-700">
						Password
					</label>
					<input
						type="password"
						{...register('password')}
						className="px-3 py-2 border border-neutral-300 bg-white text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-500"
					/>
					{errors.password && (
						<p className="text-xs text-red-600">
							{errors.password.message}
						</p>
					)}
				</div>

				<button
					type="submit"
					disabled={isSubmitting}
					className="px-6 py-2 bg-neutral-900 text-white font-medium hover:opacity-90 transition-opacity disabled:opacity-50"
				>
					{isSubmitting ? 'Creating account…' : 'Sign up'}
				</button>
			</form>
		</div>
	)
}
