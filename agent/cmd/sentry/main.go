// Command sentry is the SiteSentry server agent and command-line tool.
// Phase 8 adds register, run, service and check; for now it only reports its version.
package main

import (
	"fmt"
	"os"
)

// version is set at build time: go build -ldflags "-X main.version=1.2.3"
var version = "dev"

func main() {
	if len(os.Args) > 1 && os.Args[1] == "version" {
		fmt.Println("sentry", version)
		return
	}
	fmt.Fprintln(os.Stderr, "usage: sentry version")
	os.Exit(2)
}
