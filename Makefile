#=============================================================================
UUID=fullscreen-avoider@noobsai.github.com
SRCDIR=src
BUILDDIR=build
EXTENSIONDIR=~/.local/share/gnome-shell/extensions
EXTRA_FILE_1=monitors-config.js
#=============================================================================
clean:
	rm -rf $(BUILDDIR)

build: clean
	mkdir -p $(BUILDDIR)
	cp -r $(SRCDIR) $(BUILDDIR)/$(UUID)

zip: build
	cd $(BUILDDIR)/$(UUID) && zip -r $(UUID).zip * && mv $(UUID).zip ../

pack: clean
	mkdir -p $(BUILDDIR)
	gnome-extensions pack --force --extra-source=$(EXTRA_FILE_1) --out-dir=$(BUILDDIR) $(SRCDIR)

shexli: pack
	uvx shexli $(wildcard $(BUILDDIR)/*.zip)

install: pack
	gnome-extensions install --force $(wildcard $(BUILDDIR)/*.zip)

uninstall:
	gnome-extensions uninstall $(UUID)

remove:
	rm -rf $(EXTENSIONDIR)/$(UUID)

link: remove
	glib-compile-schemas $(SRCDIR)/schemas/
	ln -s "$(realpath ./)/$(SRCDIR)" $(UUID)
	mv $(UUID) $(EXTENSIONDIR)
