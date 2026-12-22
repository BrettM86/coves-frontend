.DEFAULT_GOAL := help
.PHONY: help release release-notes
help:
	@echo 'See RELEASING.md for make release-notes and make release VERSION=x.y.z'

release release-notes:
	@bash scripts/release.sh $@
