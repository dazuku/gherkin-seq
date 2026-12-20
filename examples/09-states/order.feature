Feature: Order

  `states` in rules.yml joins these scenarios into one state diagram.

  Scenario: Shopper pays and gets the order
    When the shopper pays with a card the bank accepts
    Then the order is "paid"
    When the shop hands it to the courier
    Then the order is "on its way"
    When the courier delivers it
    Then the order is "delivered"

  Scenario: Shopper pays after a declined card
    When the shopper pays with a card the bank declines
    Then the order is "waiting for payment"
    And the page suggests another card
    When the shopper pays with a card the bank accepts
    Then the order is "paid"

  Scenario: Shopper cancels a paid order
    Given the order is "paid"
    When the shopper cancels
    Then the order is "cancelled"
    And the shopper gets the money back

  Scenario: An order on its way cannot be cancelled
    Given the order is "on its way"
    When the shopper cancels
    Then the order does not change
