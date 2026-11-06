.PHONY: help setup test check format clean

# turtle is a Node package: Node 22.18 or newer (engines in package.json), and
# nothing else to install. These targets are thin wrappers over its npm scripts.
NPM := $(shell command -v npm 2> /dev/null)
NEED_NODE := if [ -z "$(NPM)" ]; then echo "❌ turtle needs Node 22.18 or newer: https://nodejs.org"; exit 1; fi
REQUIRE_NODE := $(NEED_NODE); [ -d node_modules ] || npm ci

help: ## Show this help message
	@echo "Available commands:"
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-15s\033[0m %s\n", $$1, $$2}'

setup: ## Install the dependencies (npm ci)
	@$(NEED_NODE)
	npm ci

test: ## Run the test suite, straight from the sources
	@$(REQUIRE_NODE)
	npm test

check: ## Type-check, and fail on unformatted files
	@$(REQUIRE_NODE)
	npm run typecheck
	npm run format:check

format: ## Format the TypeScript
	@$(REQUIRE_NODE)
	npm run format

clean: ## Remove the build output
	rm -rf dist
