import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { authClient } from '#/lib/auth-client'

export const Route = createFileRoute('/')({ component: Home })

function Home() {
	const { data: session, isPending } = authClient.useSession()
	const navigate = useNavigate()

	if (!isPending && session) navigate({
		to: '/seats',
	})

	return (
		<div className="flex flex-col items-center justify-center min-h-[calc(100vh-56px)] gap-6">
			<h1 className="text-3xl font-bold text-neutral-900">
				Seat Reservations
			</h1>
			{isPending ? (
				<div className="h-10 w-32 bg-neutral-100 animate-pulse rounded" />
			) : session ? <></> : (
				<div className="flex gap-4">
					<Link
						to="/login"
						className="px-6 py-2 border border-neutral-300 text-neutral-900 font-medium hover:bg-neutral-50 transition-colors"
					>
						Sign in
					</Link>
					<Link
						to="/signup"
						className="px-6 py-2 bg-neutral-900 text-white font-medium hover:opacity-90 transition-opacity"
					>
						Sign up
					</Link>
				</div>
			)}
		</div>
	)
}
