import { createContext } from 'react';

// The signed-in user, for components (like the menus) that are not handed it directly.
export const UserCtx = createContext(null);
