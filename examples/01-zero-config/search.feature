Feature: Product search

  Scenario: Shopper finds a product
    Given the catalogue contains "trail shoes"
    When Shopper sends "search for shoes" to Shop
    And Shop sends "query: shoes" to Catalogue
    Then Catalogue replies "1 result" to Shop
    And Shop replies "results page" to Shopper
