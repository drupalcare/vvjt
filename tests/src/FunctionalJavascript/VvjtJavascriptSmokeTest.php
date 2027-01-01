<?php

declare(strict_types=1);

namespace Drupal\Tests\vvjt\FunctionalJavascript;

use Drupal\Tests\vvj_core\FunctionalJavascript\VvjPatternJavascriptTestBase;
use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\Attributes\RunTestsInSeparateProcesses;

/**
 * Browser smoke tests for the vvjt example view custom element.
 */
#[Group('vvjt')]
#[Group('vvj_javascript')]
#[RunTestsInSeparateProcesses]
final class VvjtJavascriptSmokeTest extends VvjPatternJavascriptTestBase {

  /**
   * {@inheritdoc}
   *
   * @var list<string>
   */
  protected static $modules = [
    'node',
    'block',
    'views',
    'field',
    'file',
    'filter',
    'text',
    'vvj_core',
    'vvjt',
  ];

  /**
   * {@inheritdoc}
   */
  protected function vvjExampleViewId(): string {
    return 'vvjt_example';
  }

  /**
   * {@inheritdoc}
   */
  protected function vvjCustomElementTag(): string {
    return 'vvjt-tabs';
  }

  /**
   * Up and Down move between side tabs in a view without a Pattern.
   */
  public function testUpAndDownMoveBetweenSideTabs(): void {
    $this->config('views.view.vvjt_example')
      ->set('display.default.display_options.style.options.tabs_position', 'left')
      ->save();
    $this->drupalGet('<front>');
    $this->assertSession()->waitForElement('css', 'vvjt-tabs .vvjt-button.active');
    $this->assertSession()->elementExists('css', 'vvjt-tabs .tab-buttons[aria-orientation="vertical"]');

    $press = static fn (string $key): string => "(function () {
      const tabs = document.querySelector('vvjt-tabs');
      tabs.querySelector('[role=\"tab\"][aria-selected=\"true\"]').dispatchEvent(
        new KeyboardEvent('keydown', { key: '$key', bubbles: true, cancelable: true }));
      return tabs.getCurrentTab();
    })()";
    $this->assertSame(2, $this->getSession()->evaluateScript($press('ArrowDown')));
    $this->assertSame(1, $this->getSession()->evaluateScript($press('ArrowUp')));
  }

  /**
   * Side tabs that became a row are not announced as vertical.
   */
  public function testCollapsedSideTabsAreHorizontal(): void {
    $this->config('views.view.vvjt_example')
      ->set('display.default.display_options.style.options.tabs_position', 'left')
      ->set('display.default.display_options.style.options.available_breakpoints', '768')
      ->save();
    $down = "(function () {
      const tabs = document.querySelector('vvjt-tabs');
      tabs.goToTab(1);
      tabs.querySelector('[role=\"tab\"][aria-selected=\"true\"]').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      return tabs.getCurrentTab();
    })()";
    $vertical = "document.querySelector('vvjt-tabs .tab-buttons').getAttribute('aria-orientation') === 'vertical'";
    $this->getSession()->resizeWindow(1200, 800);
    $this->drupalGet('<front>');
    $this->assertSession()->waitForElement('css', 'vvjt-tabs .vvjt-button.active');
    // Control: a column at full width.
    $this->assertJsCondition($vertical);
    $this->assertSame(2, $this->getSession()->evaluateScript($down));

    $this->getSession()->resizeWindow(500, 800);
    $this->assertJsCondition("window.innerWidth < 768");
    $this->assertJsCondition("!($vertical)");
    $this->assertSame(1, $this->getSession()->evaluateScript($down));
  }

  /**
   * A key with Alt, Ctrl or Meta is left to the browser.
   */
  public function testBrowserShortcutsAreLeftAlone(): void {
    $this->config('views.view.vvjt_example')
      ->set('display.default.display_options.style.options.tabs_position', 'left')
      ->save();
    $this->drupalGet('<front>');
    $this->assertSession()->waitForElement('css', 'vvjt-tabs .tab-buttons[aria-orientation="vertical"]');
    $this->getSession()->executeScript(
      "window.press = (key, more) => document.querySelector('vvjt-tabs [role=tab][aria-selected=true]').dispatchEvent("
      . "new KeyboardEvent('keydown', {key: key, bubbles: true, cancelable: true, ...more}));"
    );
    foreach (['ArrowDown', 'ArrowRight', 'End'] as $key) {
      foreach (['altKey', 'ctrlKey', 'metaKey'] as $modifier) {
        $this->assertTrue($this->getSession()->evaluateScript("press('" . $key . "', {" . $modifier . ": true})"), $modifier . ' ' . $key);
      }
    }
    $this->assertSame(1, $this->getSession()->evaluateScript("document.querySelector('vvjt-tabs').getCurrentTab()"));
    // Control: the plain key moves.
    $this->getSession()->executeScript("press('ArrowDown', {});");
    $this->assertSame(2, $this->getSession()->evaluateScript("document.querySelector('vvjt-tabs').getCurrentTab()"));
  }

  /**
   * A move in the page keeps the open tab, and leaves one active tab.
   */
  public function testMovedTabsHaveOneActiveTab(): void {
    $this->drupalGet('<front>');
    $this->assertJsCondition("document.querySelector('vvjt-tabs').hydrated === true", 10000);
    $this->getSession()->executeScript(
      "window.el = document.querySelector('vvjt-tabs');"
      . " el.goToTab(2);"
      . " el.setAttribute('data-eager', '');"
      . " document.body.prepend(el);"
    );
    $this->assertSame([TRUE, 2, 1], $this->getSession()->evaluateScript(
      "[el.hydrated, el.getCurrentTab(), el.querySelectorAll('.vvjt-button.active').length]"
    ));
  }

}
