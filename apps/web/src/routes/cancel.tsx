import { createFileRoute, Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

export const Route = createFileRoute('/cancel')({
	validateSearch: (search: Record<string, unknown>) => ({
		session_id: typeof search.session_id === 'string' ? search.session_id : '',
	}),
	component: Cancel,
})

type State = 'idle' | 'loading' | 'success' | 'error'

function Cancel() {
	const { session_id } = Route.useSearch()
	const [state, setState] = useState<State>(session_id ? 'loading' : 'idle')

	useEffect(() => {
		if (!session_id) return

		fetch(`/api/reservations/cancel-by-session/${session_id}`, {
			method: 'POST',
			credentials: 'include',
		})
			.then((res) => {
				setState(res.ok ? 'success' : 'error')
			})
			.catch(() => {
				setState('error')
			})
	}, [session_id])

	const message =
		state === 'loading'
			? 'Releasing your hold...'
			: state === 'success'
				? 'Payment cancelled. Your seat hold has been released.'
				: 'Payment cancelled.'

	return (
		<div className="flex flex-col items-center justify-center min-h-[calc(100vh-56px)] gap-4">
			<p className="text-lg font-medium text-neutral-900">{message}</p>
			{state !== 'loading' && (
				<Link
					to="/seats"
					className="text-sm underline text-neutral-600 hover:text-neutral-900"
				>
					Back to seats
				</Link>
			)}
		</div>
	)
}
