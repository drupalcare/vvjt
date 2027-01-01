/**
 * @file
 * VvjtTabsElement — `<vvjt-tabs>` custom element.
 *
 * Extends `Drupal.Vvj.ElementBase` from `vvj_core`. Implements the W3C
 * ARIA APG tab pattern with keyboard navigation (Left/Right arrows, plus
 * Up/Down for side tabs; Home/End; Enter/Space activates), aria-selected sync,
 * deep-linking via URL hash. The base class + shared helpers are pulled
 * from the `Drupal.Vvj` namespace — Drupal core's cross-file sharing
 * pattern — with load order guaranteed by the `vvjt` library's
 * `dependencies:`.
 *
 * @license SPDX-License-Identifier: GPL-2.0-or-later
 */

// phpcs:disable Drupal.NamingConventions.UpperCaseConstant
// phpcs:disable Generic.PHP.UpperCaseConstant
// phpcs:disable Squiz.WhiteSpace.OperatorSpacing

((Drupal) => {
  const { ElementBase, handleArrowKeyNav, wireDeeplink, writeDeeplinkHash } =
    Drupal.Vvj;

  class VvjtTabsElement extends ElementBase {
    static get patternSlug() {
      return 'vvjt';
    }

    onHydrate() {
      /** @type {HTMLElement | null} */
      this._inner = this.querySelector(':scope > .vvjt-inner');
      if (!this._inner) {
        return;
      }

      // Pattern instances get the corrected ARIA; writeState() is gated on
      // the same class in ElementBase.
      this._pattern = this.classList.contains('vvj-pattern');
      /** @type {NodeListOf<HTMLElement>} */
      this._buttons = this._inner.querySelectorAll('.vvjt-button');
      /** @type {NodeListOf<HTMLElement>} */
      this._panes = this._inner.querySelectorAll('.vvjt-pane');

      this._initAria();
      this._watchOrientation();
      this._wireClicks();
      this._wireKeyboard();
      this._updateAriaLabels();
      this._disableNestedLinks();
      this._wireDeeplink();
    }

    // -----------------------------------------------------------------
    // Initial state.
    // -----------------------------------------------------------------

    _initAria() {
      // The first tab, or after a move in the page the one that was open.
      const open = this._wasSetUp
        ? Math.max(
            0,
            Array.from(this._buttons).findIndex(
              (button) => button.getAttribute('aria-selected') === 'true',
            ),
          )
        : 0;
      this._wasSetUp = true;
      this._buttons.forEach((button, index) => {
        const isOpen = index === open;
        button.setAttribute('aria-selected', isOpen ? 'true' : 'false');
        if (!this._pattern) {
          button.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        }
        button.setAttribute('tabindex', isOpen ? '0' : '-1');
        button.classList.toggle('active', isOpen);
      });
      this._panes.forEach((pane, index) => {
        const isOpen = index === open;
        pane.style.display = isOpen ? 'block' : 'none';
        pane.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
      });
      this._writeState(open);
    }

    /**
     * Keeps `aria-orientation` true to the layout on screen.
     *
     * Side tabs become a row when there is little room: at the view's
     * breakpoint, or at a Pattern's own width. The stylesheet decides that, so
     * it is read here instead of repeating the breakpoints. The Up and Down
     * keys follow the attribute.
     */
    _watchOrientation() {
      const list = this._inner?.querySelector('.tab-buttons');
      if (!list) {
        return;
      }
      const update = () => {
        const { display, flexDirection } = getComputedStyle(list);
        if (display.endsWith('flex') && flexDirection.startsWith('column')) {
          list.setAttribute('aria-orientation', 'vertical');
        } else if (this._pattern) {
          list.setAttribute('aria-orientation', 'horizontal');
        } else {
          list.removeAttribute('aria-orientation');
        }
      };
      update();
      if ('ResizeObserver' in window) {
        const observer = new ResizeObserver(update);
        observer.observe(this);
        observer.observe(list);
        this.signal.addEventListener('abort', () => observer.disconnect(), {
          once: true,
        });
      }
    }

    /**
     * Writes the active tab (0-based) through the shared state contract.
     *
     * @param {number} index
     *   The 0-based index of the active tab.
     */
    _writeState(index) {
      this.writeState({
        index,
        total: this._buttons.length,
        items: this._buttons,
      });
    }

    _updateAriaLabels() {
      // The accessible name comes from the tab's own content (visible text,
      // plus any image alt), so the spoken name contains the visible words.
      // A label is set only when the content gives no name at all.
      this._buttons.forEach((button, index) => {
        const hasText = button.textContent?.trim() !== '';
        const hasAlt = Array.from(button.querySelectorAll('img')).some(
          (img) => (img.getAttribute('alt') ?? '').trim() !== '',
        );
        if (hasText || hasAlt) {
          button.removeAttribute('aria-label');
        } else {
          button.setAttribute(
            'aria-label',
            Drupal.t('Tab @index', { '@index': index + 1 }),
          );
        }
      });
    }

    _disableNestedLinks() {
      this._buttons.forEach((button) => {
        const links = button.querySelectorAll('a:not(.vvjt-button)');
        links.forEach((link) => {
          link.setAttribute(
            'data-original-href',
            link.getAttribute('href') ?? '',
          );
          link.removeAttribute('href');
          link.addEventListener(
            'click',
            (event) => {
              event.preventDefault();
            },
            { signal: this.signal },
          );
        });
      });
    }

    // -----------------------------------------------------------------
    // Click + keyboard.
    // -----------------------------------------------------------------

    _wireClicks() {
      this.addEventListener('click', this._onClick, { signal: this.signal });
    }

    _wireKeyboard() {
      this._buttons.forEach((button, index) => {
        button.addEventListener(
          'keydown',
          (event) => {
            // A browser shortcut, such as Alt+Left (Back).
            if (event.altKey || event.ctrlKey || event.metaKey) {
              return;
            }
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              button.click();
              return;
            }
            // Tabs in a column also take Up/Down; see _watchOrientation().
            if (
              (event.key === 'ArrowUp' || event.key === 'ArrowDown') &&
              this._inner?.querySelector(
                '.tab-buttons[aria-orientation="vertical"]',
              )
            ) {
              event.preventDefault();
              const count = this._buttons.length;
              const step = event.key === 'ArrowDown' ? 1 : count - 1;
              const target = this._buttons[(index + step) % count];
              target.focus();
              target.click();
              return;
            }
            // Only arrow/Home/End navigate; any other key (Tab, letters, …)
            // must be a no-op as in v1. Without this guard the block below
            // re-activates the current tab on every keystroke (focus never
            // moved, so activeElement is still the current button).
            if (
              !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)
            ) {
              return;
            }
            // Left/Right work in every layout, side tabs included (matches v1).
            handleArrowKeyNav(event, this._buttons, index, {
              horizontal: true,
            });
            // After arrow nav, also activate the new button (showTab on
            // focus), per ARIA APG "automatic activation" pattern.
            const focused = document.activeElement;
            if (
              focused instanceof HTMLElement &&
              Array.from(this._buttons).includes(focused)
            ) {
              focused.click();
            }
          },
          { signal: this.signal },
        );
      });
    }

    _onClick = (event) => {
      /** @type {HTMLElement | null} */
      const button = /** @type {HTMLElement} */ (event.target).closest(
        '.vvjt-button',
      );
      if (!button || !this._inner) {
        return;
      }

      // Anchor (deeplink) buttons let the hashchange listener handle
      // activation; click is informational. Otherwise prevent default.
      const deeplinkEnabled = this._inner.dataset.deeplinkEnabled === 'true';
      if (!(
        deeplinkEnabled &&
        button.tagName === 'A' &&
        /** @type {HTMLAnchorElement} */ (button).href
      )) {
        event.preventDefault();
      }

      const pane = this._paneForButton(button);
      if (!pane) {
        return;
      }
      // No View Transition here: its whole-page snapshot fade flickers on
      // iOS (vvjb #3638891).
      this._showTab(button, pane, true);

      if (deeplinkEnabled && this._inner.dataset.deeplinkId) {
        const index = Array.from(this._buttons).indexOf(button) + 1;
        writeDeeplinkHash('tabs', this._inner.dataset.deeplinkId, index);
      }
    };

    /**
     * @param {HTMLElement} activeButton
     *   The tab button to make active.
     * @param {HTMLElement} activePane
     *   The pane to show.
     * @param {boolean} moveFocus
     *   TRUE to move keyboard focus to the active tab button.
     */
    _showTab(activeButton, activePane, moveFocus) {
      this._panes.forEach((pane) => {
        pane.style.display = 'none';
        pane.setAttribute('aria-hidden', 'true');
      });
      this._buttons.forEach((button) => {
        button.classList.remove('active');
        button.setAttribute('tabindex', '-1');
        button.setAttribute('aria-selected', 'false');
        if (!this._pattern) {
          button.setAttribute('aria-expanded', 'false');
        }
      });
      activePane.style.display = 'block';
      activePane.setAttribute('aria-hidden', 'false');
      activeButton.classList.add('active');
      activeButton.setAttribute('tabindex', '0');
      activeButton.setAttribute('aria-selected', 'true');
      if (!this._pattern) {
        activeButton.setAttribute('aria-expanded', 'true');
      }
      this._writeState(Array.from(this._buttons).indexOf(activeButton));
      if (moveFocus) {
        activeButton.focus();
      }
      // Re-attach Drupal.behaviors on the newly visible pane so nested
      // views, field-group tabs, etc. wake up. Same as v1.
      requestAnimationFrame(() => {
        Drupal.attachBehaviors(activePane, drupalSettings);
      });
      this.emit('tab-shown', { button: activeButton, pane: activePane });
    }

    /**
     * Resolve the pane corresponding to a tab button by matching
     * `vvjt-button-{uid}-{n}` ↔ `vvjt-pane-{uid}-{n}`.
     *
     * @param {HTMLElement} button
     *   The tab button whose pane is wanted.
     * @return {HTMLElement | null}
     *   The matching pane, or null when none is found.
     */
    _paneForButton(button) {
      if (!this._inner) {
        return null;
      }
      const idParts = button.id.split('-');
      if (idParts.length < 4) {
        return null;
      }
      // Drop 'vvjt-button-' prefix; rest is `{uid}-{n}`.
      const rawId = idParts.slice(2).join('-');
      return this._inner.querySelector(`#vvjt-pane-${rawId}`);
    }

    // -----------------------------------------------------------------
    // Deep linking.
    // -----------------------------------------------------------------

    _wireDeeplink() {
      if (!this._inner) {
        return;
      }
      const enabled = this._inner.dataset.deeplinkEnabled === 'true';
      const id = this._inner.dataset.deeplinkId;
      if (!enabled || !id) {
        return;
      }
      wireDeeplink(this, 'tabs', id, this.signal, (panelIndex) => {
        const button = this._buttons[panelIndex - 1];
        const pane = button ? this._paneForButton(button) : null;
        if (button && pane) {
          this._showTab(button, pane, false);
        }
      });
    }

    // -----------------------------------------------------------------
    // Public API (backs the Drupal.vvjt.* compat shim).
    // -----------------------------------------------------------------

    /**
     * Activate a tab by its 1-based index.
     *
     * @param {number} tabIndex
     *   The 1-based index of the tab to activate.
     * @return {boolean} True if the tab was activated.
     */
    goToTab(tabIndex) {
      const button = this._buttons[tabIndex - 1];
      const pane = button ? this._paneForButton(button) : null;
      if (!button || !pane) {
        return false;
      }
      this._showTab(button, pane, false);
      if (
        this._inner &&
        this._inner.dataset.deeplinkEnabled === 'true' &&
        this._inner.dataset.deeplinkId
      ) {
        writeDeeplinkHash('tabs', this._inner.dataset.deeplinkId, tabIndex);
      }
      return true;
    }

    /**
     * @return {number|null} 1-based index of the active tab, or null.
     */
    getCurrentTab() {
      for (let i = 0; i < this._buttons.length; i += 1) {
        if (this._buttons[i].getAttribute('aria-selected') === 'true') {
          return i + 1;
        }
      }
      return null;
    }

    /**
     * @return {number} Total number of tabs.
     */
    getTotalTabs() {
      return this._buttons.length;
    }
  }

  if (!customElements.get('vvjt-tabs')) {
    customElements.define('vvjt-tabs', VvjtTabsElement);
  }
})(Drupal);
