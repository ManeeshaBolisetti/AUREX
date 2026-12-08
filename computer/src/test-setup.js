import '@testing-library/jest-dom/vitest'
import { configure } from '@testing-library/react'

// "findBy..." and "waitFor" give up after 1 second by default, which is too short when the PC is
// busy (for example while the backend tests run at the same time).
configure({ asyncUtilTimeout: 10000 })
