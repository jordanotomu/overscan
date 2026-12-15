import { z } from 'zod';

// The page's content security policy forbids eval, which zod would otherwise
// try for speed. Import this before anything that builds a schema.
z.config({ jitless: true });
