Feature: Checkout page

  The test can only look at the requests once the page is done, so it checks
  them last. `after` in rules.yml draws each one where it happened.

  Scenario: Shopper pays after a declined card
    When the shopper pays with "expired card"
    Then the page shows "Card declined"
    When the shopper pays with "valid card"
    Then the page shows "Order confirmed"
    And the page sent the payment API "expired card"
    And the payment API answered "expired card" with 402
    And the page sent the payment API "valid card"
    And the payment API answered "valid card" with 200
