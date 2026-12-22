# Oracles: Agent Guide

Model-based tests: a small independent model of the queue, scoring, rounds, rescans or the connection runs next to the real code, and both must agree. Read [README.md](README.md) before adding or changing one.

- When one fails, the real code is wrong until you can show that the model is. Never adjust the model just to make it pass
- A failure prints its seed. Turn it into a normal test next to the code as well
- A model must not import the logic it checks
